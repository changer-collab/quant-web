import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { StrategyGridNew } from '../src/components/strategy-grid-new';
import { getUiCopy, type StrategyRow, type LanguageCode } from '../src/appData';

const mockUi = getUiCopy('zh');

const mockStrategies: StrategyRow[] = [
  {
    id: 's1',
    name: 'dual_ma',
    description: '双均线',
    capability: {
      role: 'standalone',
      canBacktest: true,
      canDiagnose: true,
      markets: ['CN_A'],
      timeframes: ['1d'],
    },
    category: 'non_factor',
    subcategory: 'trend_cta',
    workflowReady: true,
    params: [],
  } as any,
  {
    id: 's2',
    name: 'rsi_reversal',
    description: 'RSI反转',
    capability: {
      role: 'selector',
      canBacktest: false,
      canDiagnose: false,
      markets: [],
      timeframes: [],
      unavailableReason: 'COMPONENT_ONLY',
    },
    category: 'non_factor',
    subcategory: 'trend_cta',
    workflowReady: true,
    params: [],
  } as any,
];

describe('StrategyGridNew', () => {
  it('groups strategies by category and subcategory', () => {
    render(
      <StrategyGridNew
        strategies={mockStrategies}
        onEnterWorkspace={() => {}}
        ui={mockUi}
        language={'zh' as LanguageCode}
      />
    );
    expect(screen.getByText('双均线')).toBeDefined();
    expect(screen.getByText('RSI反转')).toBeDefined();
  });

  it('clicking a card calls onEnterWorkspace', () => {
    const onEnter = vi.fn();
    render(
      <StrategyGridNew
        strategies={mockStrategies}
        onEnterWorkspace={onEnter}
        ui={mockUi}
        language={'zh' as LanguageCode}
      />
    );
    fireEvent.click(screen.getByText('双均线'));
    expect(onEnter).toHaveBeenCalledWith(expect.objectContaining({ name: 'dual_ma' }));
  });

  it('does not call onEnterWorkspace when the strategy has no executable capability', () => {
    const onEnter = vi.fn();
    render(
      <StrategyGridNew
        strategies={mockStrategies}
        onEnterWorkspace={onEnter}
        ui={mockUi}
        language={'zh' as LanguageCode}
      />
    );
    fireEvent.click(screen.getByText('RSI反转'));
    expect(onEnter).not.toHaveBeenCalled();
    expect(screen.getByText(mockUi.navigation.componentOnly)).toBeDefined();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
