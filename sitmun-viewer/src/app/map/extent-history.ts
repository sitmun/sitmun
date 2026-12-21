import type { MapExtent } from './map-view-snapshot';

/** The part of a SITNA map the history reads, moves and listens to. */
export interface ExtentHistoryMap {
  getExtent(): MapExtent;
  setExtent(
    extent: MapExtent,
    options: { animate: boolean },
    callback?: (extent: MapExtent) => void
  ): unknown;
  on(event: string, handler: () => void): unknown;
}

// SITNA Consts.event.ZOOM: fired on every OpenLayers moveend, pan included.
const MOVE_END = 'zoom.tc';
const SETTLE_MS = 300;
const DEFAULT_CAP = 50;

function sameExtent(a: MapExtent, b: MapExtent): boolean {
  const tolerance = Math.abs(a[2] - a[0]) * 1e-6;
  return a.every((value, i) => Math.abs(value - b[i]) <= tolerance);
}

/** Back and forward stacks of map extents around the current one, like a browser history. */
export class ExtentHistory {
  private readonly backStack: MapExtent[] = [];
  private readonly nextStack: MapExtent[] = [];

  constructor(
    private current: MapExtent,
    private readonly cap = DEFAULT_CAP
  ) {}

  get canBack(): boolean {
    return this.backStack.length > 0;
  }

  get canNext(): boolean {
    return this.nextStack.length > 0;
  }

  /** Records a move to `extent`; a new move drops the forward stack. */
  record(extent: MapExtent): void {
    if (sameExtent(extent, this.current)) {
      return;
    }
    this.backStack.push(this.current);
    if (this.backStack.length > this.cap) {
      this.backStack.shift();
    }
    this.nextStack.length = 0;
    this.current = extent;
  }

  /** Replaces the current extent without a history step: where a Back or Next landed. */
  settle(extent: MapExtent): void {
    this.current = extent;
  }

  back(): MapExtent | undefined {
    return this.step(this.backStack, this.nextStack);
  }

  next(): MapExtent | undefined {
    return this.step(this.nextStack, this.backStack);
  }

  private step(from: MapExtent[], to: MapExtent[]): MapExtent | undefined {
    const target = from.pop();
    if (target) {
      to.push(this.current);
      this.current = target;
    }
    return target;
  }
}

function historyButton(
  doc: Document,
  label: string,
  kind: 'back' | 'next'
): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `tc-ctl-btn tc-float-btn sitmun-extent-history-${kind}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.disabled = true;
  return button;
}

/**
 * Adds Back and Next buttons to `host` and records each map move once it has settled.
 * The moves Back and Next cause are not recorded.
 */
export function attachExtentHistory(
  map: ExtentHistoryMap,
  host: HTMLElement,
  labels: { back: string; next: string }
): void {
  const doc = host.ownerDocument;
  const history = new ExtentHistory(map.getExtent());
  const row = doc.createElement('div');
  row.className = 'sitmun-extent-history';
  const back = historyButton(doc, labels.back, 'back');
  const next = historyButton(doc, labels.next, 'next');
  row.append(back, next);
  host.append(row);

  let restoring = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const refresh = () => {
    back.disabled = !history.canBack;
    next.disabled = !history.canNext;
  };

  const go = (target: MapExtent | undefined) => {
    if (!target) {
      return;
    }
    clearTimeout(timer);
    restoring = true;
    refresh();
    map.setExtent(target, { animate: false }, (landed) => {
      history.settle(landed ?? map.getExtent());
      restoring = false;
    });
  };

  map.on(MOVE_END, () => {
    if (restoring) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      history.record(map.getExtent());
      refresh();
    }, SETTLE_MS);
  });

  back.addEventListener('click', () => go(history.back()));
  next.addEventListener('click', () => go(history.next()));
}
