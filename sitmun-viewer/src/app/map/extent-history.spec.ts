import {
  attachExtentHistory,
  ExtentHistory,
  type ExtentHistoryMap
} from './extent-history';
import type { MapExtent } from './map-view-snapshot';

const A: MapExtent = [0, 0, 10, 10];
const B: MapExtent = [10, 10, 20, 20];
const C: MapExtent = [20, 20, 30, 30];
const D: MapExtent = [30, 30, 40, 40];

describe('ExtentHistory', () => {
  it('goes back and forward through the recorded extents', () => {
    const history = new ExtentHistory(A);
    history.record(B);
    history.record(C);

    expect(history.back()).toEqual(B);
    expect(history.back()).toEqual(A);
    expect(history.back()).toBeUndefined();
    expect(history.next()).toEqual(B);
    expect(history.next()).toEqual(C);
    expect(history.next()).toBeUndefined();
  });

  it('reports whether back and next have somewhere to go', () => {
    const history = new ExtentHistory(A);
    expect([history.canBack, history.canNext]).toEqual([false, false]);
    history.record(B);
    expect([history.canBack, history.canNext]).toEqual([true, false]);
    history.back();
    expect([history.canBack, history.canNext]).toEqual([false, true]);
  });

  it('clears the forward stack when a new move follows back', () => {
    const history = new ExtentHistory(A);
    history.record(B);
    history.record(C);
    history.back();

    history.record(D);

    expect(history.canNext).toBe(false);
    expect(history.back()).toEqual(B);
  });

  it('ignores a move that ends where the map already is', () => {
    const history = new ExtentHistory(A);
    history.record([0, 0, 10 + 1e-9, 10]);
    expect(history.canBack).toBe(false);
  });

  it('keeps only the most recent extents up to the cap', () => {
    const history = new ExtentHistory([0, 0, 1, 1], 3);
    for (let i = 1; i <= 5; i++) {
      history.record([i, i, i + 1, i + 1]);
    }

    const visited: MapExtent[] = [];
    for (let extent = history.back(); extent; extent = history.back()) {
      visited.push(extent);
    }
    expect(visited).toEqual([
      [4, 4, 5, 5],
      [3, 3, 4, 4],
      [2, 2, 3, 3]
    ]);
  });
});

describe('attachExtentHistory', () => {
  function fakeMap(start: MapExtent) {
    let extent = start;
    const handlers: Record<string, () => void> = {};
    const map: ExtentHistoryMap & { moveTo(e: MapExtent): void } = {
      getExtent: () => extent,
      setExtent: (target, _options, callback) => {
        // fit() lands on a slightly different extent, and fires moveend.
        extent = [target[0], target[1], target[2] + 0.5, target[3]];
        callback?.(extent);
        handlers['zoom.tc']?.();
      },
      on: (event, handler) => {
        handlers[event] = handler;
      },
      moveTo(e) {
        extent = e;
        handlers['zoom.tc']?.();
      }
    };
    return map;
  }

  const labels = { back: 'Previous view', next: 'Next view' };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('adds disabled Back and Next buttons to the host', () => {
    const host = document.createElement('div');
    attachExtentHistory(fakeMap(A), host, labels);

    const [back, next] = Array.from(host.querySelectorAll('button'));
    expect(back.getAttribute('aria-label')).toBe('Previous view');
    expect(back.title).toBe('Previous view');
    expect(next.getAttribute('aria-label')).toBe('Next view');
    expect([back.disabled, next.disabled]).toEqual([true, true]);
  });

  it('records a move once it settles and returns to it with Back and Next', () => {
    const host = document.createElement('div');
    const map = fakeMap(A);
    attachExtentHistory(map, host, labels);
    const [back, next] = Array.from(host.querySelectorAll('button'));

    map.moveTo(B);
    expect(back.disabled).toBe(true);
    jest.runAllTimers();
    expect(back.disabled).toBe(false);

    back.click();
    jest.runAllTimers();
    expect(map.getExtent()[0]).toBe(A[0]);
    expect([back.disabled, next.disabled]).toEqual([true, false]);

    next.click();
    jest.runAllTimers();
    expect(map.getExtent()[0]).toBe(B[0]);
    expect([back.disabled, next.disabled]).toEqual([false, true]);
  });

  it('collapses a burst of moves into one step', () => {
    const host = document.createElement('div');
    const map = fakeMap(A);
    attachExtentHistory(map, host, labels);
    const [back] = Array.from(host.querySelectorAll('button'));

    map.moveTo(B);
    map.moveTo(C);
    jest.runAllTimers();
    back.click();
    jest.runAllTimers();

    expect(map.getExtent()[0]).toBe(A[0]);
    expect(back.disabled).toBe(true);
  });
});
