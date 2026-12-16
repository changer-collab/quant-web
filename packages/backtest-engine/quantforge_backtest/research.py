"""单标的日线研究回放，收盘提交、次日开盘一次性撮合。"""

from dataclasses import dataclass, field
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP

from quantforge_strategy import Account, Bar, Order, OrderSide, OrderStatus, OrderType, Position


@dataclass(frozen=True)
class ResearchSession:
    date: str
    status: str
    bar: Bar | None
    previous_close: Decimal
    upper_limit: Decimal
    lower_limit: Decimal
    lot_size: int
    price_tick: Decimal


@dataclass(frozen=True)
class ResearchRules:
    initial_cash: Decimal
    commission_rate: Decimal
    min_commission: Decimal
    stamp_tax_rate: Decimal
    slippage_rate: Decimal
    participation_rate: Decimal


@dataclass
class ResearchExecution:
    equity_curve: list[dict] = field(default_factory=list)
    orders: list[dict] = field(default_factory=list)
    trades: list[dict] = field(default_factory=list)


def _money(value):
    return value.quantize(Decimal(".01"), rounding=ROUND_HALF_UP)


def settled_notional(price, quantity):
    return _money(Decimal(str(price)) * quantity)


def open_fill_price(open_price, tick, slippage, side):
    buy = side == OrderSide.Buy
    multiplier = 1 + slippage if buy else 1 - slippage
    ticks = (open_price * multiplier / tick).to_integral_value(
        rounding=ROUND_CEILING if buy else ROUND_FLOOR)
    return ticks * tick


def opening_share_cap(previous_volume, participation_rate, lot_size):
    lots = (previous_volume * participation_rate / lot_size).to_integral_value(rounding=ROUND_FLOOR)
    return int(lots) * lot_size


def opening_fees(notional, rules, side):
    commission = max(notional * rules.commission_rate, rules.min_commission)
    tax = notional * rules.stamp_tax_rate if side == OrderSide.Sell else Decimal(0)
    return _money(commission), _money(tax)


class _Context:
    def __init__(self, symbol, rules):
        self.rules = rules
        self.cash = _money(rules.initial_cash)
        self.position = Position(symbol)
        self.average = Decimal(0)
        self.value = Decimal(0)
        self.pending = []
        self.accepting = False
        self.result = ResearchExecution()

    def submit_order(self, request):
        if not self.accepting:
            raise RuntimeError("仅允许正式交易日收盘信号提交订单")
        self.pending.append(request)

    def get_position(self, symbol):
        if self.position.symbol == symbol and self.position.quantity:
            return self.position

    def get_all_positions(self):
        return [self.position] if self.position.quantity else []

    def get_account(self):
        return Account(float(self.rules.initial_cash), float(self.cash), float(self.cash + self.value),
                       {p.symbol: p for p in self.get_all_positions()})

    def log(self, level, message, data=None):
        pass

    def mark(self, price):
        self.value = _money(price * int(self.position.quantity))
        self.position.market_value = float(self.value)
        self.position.unrealized_pnl = float(self.value - self.average * int(self.position.quantity))

    def attempt(self, request, day, order_id):
        pos = self.position
        if request.symbol != pos.symbol:
            return "invalid_symbol"
        if request.type != OrderType.Market:
            return "unsupported_order_type"
        qty = request.quantity
        if qty <= 0 or not float(qty).is_integer():
            return "invalid_quantity"
        if day.status == "suspended":
            return "suspended"
        if qty % day.lot_size:
            return "invalid_quantity"
        qty = int(qty)
        buy = request.side == OrderSide.Buy
        opening = Decimal(str(day.bar.open))
        price = open_fill_price(opening, Decimal(str(day.price_tick)), self.rules.slippage_rate, request.side)
        upper, lower = Decimal(str(day.upper_limit)), Decimal(str(day.lower_limit))
        if (buy and (opening >= upper or price > upper)) or (not buy and (opening <= lower or price < lower)):
            return "price_limit"
        if self.remaining is None:
            return "no_previous_volume"
        if qty > self.remaining:
            return "participation_limit"
        notional = settled_notional(price, qty)
        commission, tax = opening_fees(notional, self.rules, request.side)
        fees = commission + tax
        if buy:
            if notional + fees > self.cash:
                return "insufficient_cash"
            self.average = (self.average * int(pos.quantity) + notional) / (int(pos.quantity) + qty)
            self.cash -= notional + fees
            pos.quantity += qty
        else:
            if qty > pos.available_qty:
                return "insufficient_available_shares"
            if self.cash + notional < fees:
                return "insufficient_cash"
            self.cash += notional - fees
            pos.quantity -= qty
            pos.available_qty -= qty
            if not pos.quantity:
                self.average = Decimal(0)
        pos.avg_price = float(self.average)
        self.mark(opening)
        self.remaining -= qty
        trades = self.result.trades
        trades.append(dict(id=str(len(trades) + 1), orderId=order_id, symbol=pos.symbol,
                           side=request.side.value, date=day.date, price=price, quantity=qty,
                           commission=commission, stampTax=tax, totalFees=fees))
        return None

    def settle(self, strategy, submitted, day):
        orders = self.result.orders
        for request in self.pending:
            oid = str(len(orders) + 1)
            if day is None:
                reason, status = "outside_run_range", OrderStatus.Expired
            else:
                reason = self.attempt(request, day, oid)
                status = OrderStatus.Rejected if reason else OrderStatus.Filled
            filled = 0 if reason else request.quantity
            orders.append(dict(id=oid, symbol=request.symbol, side=request.side.value,
                               type=request.type.value, quantity=request.quantity,
                               submittedDate=submitted, attemptDate=day.date if day else None,
                               status=status.value, reason=reason, filledQty=filled,
                               strategyReason=request.reason))
            strategy.on_order(Order(
                oid, request.symbol, request.side, request.type, request.quantity,
                filled_qty=filled, status=status, reason=reason or request.reason,
                price=float(self.result.trades[-1]["price"]) if filled else None,
                timestamp=day.bar.timestamp if day and day.bar else 0,
            ), self)
        self.pending.clear()


def run_research_backtest(strategy, sessions, *, start_date, end_date, rules, on_progress=None):
    days = [s for s in sessions if start_date <= s.date <= end_date]
    ctx = _Context(next(s.bar.symbol for s in days if s.bar), rules)
    strategy.init(ctx)
    volume = None
    close = Decimal(0)
    for session in sessions:
        if session.date < start_date and session.bar:
            strategy.warmup_bar(session.bar)
            volume = Decimal(str(session.bar.volume))
            close = Decimal(str(session.bar.close))

    for i, day in enumerate(days):
        ctx.position.available_qty = ctx.position.quantity
        ctx.remaining = None
        if day.bar and volume is not None:
            ctx.remaining = opening_share_cap(volume, rules.participation_rate, day.lot_size)
        if i:
            ctx.settle(strategy, days[i - 1].date, day)
        if day.bar:
            volume = Decimal(str(day.bar.volume))
            close = Decimal(str(day.bar.close))
        ctx.mark(close)
        if day.bar:
            ctx.accepting = True
            strategy.on_bar(day.bar, ctx)
            ctx.accepting = False
        if i == len(days) - 1:
            ctx.settle(strategy, day.date, None)
        ctx.result.equity_curve.append(dict(date=day.date, cash=ctx.cash,
                                            positionValue=ctx.value, equity=ctx.cash + ctx.value))
        if on_progress:
            on_progress(i + 1, len(days))
    strategy.finish()
    return ctx.result
