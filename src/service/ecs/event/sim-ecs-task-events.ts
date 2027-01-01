import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimEcsTask } from "../task/sim-ecs-task.js";
import type { SimEcsEventBus } from "./sim-ecs-event-bus.js";

interface SimEcsTaskEventsProperties {
  readonly bus: SimEcsEventBus;
  readonly background: BackgroundScheduler;
}

/**
 * Sends an `ECS Task State Change` event each time a simulated task, or
 * a container of one, changes.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_task_events.html
 */
export class SimEcsTaskEvents {
  private readonly bus: SimEcsEventBus;
  private readonly background: BackgroundScheduler;
  #isWithholding = false;

  constructor(properties: SimEcsTaskEventsProperties) {
    this.bus = properties.bus;
    this.background = properties.background;
  }

  /**
   * Send nothing about what one piece of work does to tasks.
   *
   * Closing an environment stops the tasks its services are running, and that
   * is not to leave new work behind it. The environment carries on working
   * afterwards, and so do the events.
   */
  withhold(work: () => void): void {
    this.#isWithholding = true;

    try {
      work();
    } finally {
      this.#isWithholding = false;
    }
  }

  /**
   * Report a task as it stands now.
   *
   * The task is read here and the event is sent on background work, so each
   * event has the state the task was in at the time.
   */
  report(task: SimEcsTask, version: number): void {
    if (this.#isWithholding) {
      return;
    }

    const time = this.background.now();
    const { tags: _tags, ...detail } = task.toOutput();

    this.background.schedule(async () => {
      await this.bus.send({
        detailType: "ECS Task State Change",
        resources: [task.taskArn],
        time,
        detail: { ...detail, version, updatedAt: time },
      });
    });
  }
}
