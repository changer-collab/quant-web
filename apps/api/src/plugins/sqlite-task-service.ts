import { RunRepository } from '../storage/run-repo.js';
import type { TaskService, TaskView, TaskEvent, TaskEventHandler } from './task-service.js';
import type { SqliteTaskRepository as TaskRepository } from '../storage/task-repo.js';
import { TaskStatus, TaskType } from '../types.js';

export class SqliteTaskService implements TaskService {
  private readonly subscribers = new Map<string, Set<TaskEventHandler>>();
  private idCounter = 0;

  constructor(private repo: TaskRepository) {}

  async init(): Promise<void> {
    // 从数据库加载最大 ID
    const tasks = await this.repo.list();
    if (tasks.length > 0) {
      const maxId = Math.max(
        ...tasks.map((t) => {
          const num = Number(/^task-(\d+)$/.exec(t.id)?.[1]);
          return isNaN(num) ? 0 : num;
        })
      );
      this.idCounter = maxId;
    }
  }

  async submit(type: TaskType, payload: Record<string, unknown>): Promise<TaskView> {
    const id = `task-${++this.idCounter}`;
    const task: TaskView = {
      id,
      type,
      status: TaskStatus.Pending,
      payload,
      submittedAt: Date.now(),
      progress: 0,
      lines: [],
    };
    await this.repo.save(task);
    this.publish(id, { type: 'status', taskId: id, message: task.status });
    return task;
  }

  async get(taskId: string): Promise<TaskView | undefined> {
    new RunRepository().expire();
    return this.repo.getById(taskId);
  }

  async list(filter?: { type?: TaskType; status?: TaskStatus }): Promise<TaskView[]> {
    return this.repo.list(filter);
  }

  subscribe(taskId: string, handler: TaskEventHandler): () => void {
    if (!this.subscribers.has(taskId)) {
      this.subscribers.set(taskId, new Set());
    }
    this.subscribers.get(taskId)!.add(handler);
    return () => {
      const set = this.subscribers.get(taskId);
      set?.delete(handler);
      if (!set?.size) this.subscribers.delete(taskId);
    };
  }

  async updateTask(taskId: string, updates: Partial<TaskView>, event?: TaskEvent): Promise<void> {
    const task = await this.repo.getById(taskId);
    if (!task) return;

    const updated = { ...task, ...updates };
    await this.repo.save(updated);

    if (event) {
      this.publish(taskId, event);
    }
  }

  publish(taskId: string, event: TaskEvent): void {
    this.subscribers.get(taskId)?.forEach((h) => h(event));
  }
}
