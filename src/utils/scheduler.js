class Scheduler {
  constructor() {
    this._monitors = new Map();
  }

  addMonitor(subreddit, monitor) {
    this._monitors.set(subreddit, monitor);
  }

  startAll() {
    for (const m of this._monitors.values()) {
      m.start();
    }
  }

  stopAll() {
    for (const m of this._monitors.values()) {
      m.stop();
    }
  }

  getStatus() {
    const status = {};
    for (const [sub, m] of this._monitors) {
      status[sub] = { running: m._running, stopped: m._stopped };
    }
    return status;
  }
}

module.exports = { Scheduler };
