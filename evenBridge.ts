/**
 * Adapter for `@evenrealities/even_hub_sdk` (0.0.16+).
 * Drives 4 live switchable watch-faces (`eclipse`, `sbb`, `aisle`, `carved`) with:
 * - Split `attachHost()` -> native storage load -> `initDisplay()` boot order
 * - Transactional `rebuildPageContainer` guarded by monotonic `layoutGeneration`
 * - Separate `committedHashes` (updated ONLY on `success`) and `pendingById` merge map
 *   so rapid user inputs NEVER drop unrelated dirty tiles
 * - Bounded retry backoff on failed BLE image updates
 * - Clean `shutdown()` lifecycle invalidation
 */

import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  OsEventTypeList,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import type { Corridor } from './corridors';
import type { CorridorAnalysis } from './exposure';
import { renderHudTiles, type RenderedTile } from './hudStyles';
import {
  buildG2Frame,
  buildTileHashes,
  getStyleSpec,
  type HudStyleId,
} from './renderG2';

export interface BridgeActions {
  onFlipDirection: () => void;
  onToggleMode: () => void;
  onToggleFacing: () => void;
  onCycleCorridor: (delta: number) => void;
  onExitRequested: () => void;
}

interface PendingEntry {
  tile: RenderedTile;
  hash: string;
  gen: number;
  retries: number;
}

export class ShadowSeatBridge {
  private bridge: EvenAppBridge | null = null;
  private initialized = false;
  private closing = false;
  private rebuilding = false;
  private layoutGeneration = 0;
  private activeStyle: HudStyleId = 'eclipse';
  private committedHashes = new Map<number, string>();
  private pendingById = new Map<number, PendingEntry>();
  private lastWinnerSide: 'LEFT' | 'RIGHT' | null = null;
  private clearFirstTileId: number | null = null;
  private pushing = false;
  private lastHint = '';
  private desiredFrame: { corridor: Corridor; analysis: CorridorAnalysis; style: HudStyleId } | null = null;
  private unsubscribe: (() => void) | null = null;

  get isConnected(): boolean {
    return this.bridge !== null && this.initialized && !this.closing;
  }

  get sourceMode(): 'split' | 'single' {
    return 'split';
  }

  private buildContainerPayload(style: HudStyleId, hintText: string) {
    const spec = getStyleSpec(style);
    const imageObject = spec.images.map(
      (r) =>
        new ImageContainerProperty({
          xPosition: r.x,
          yPosition: r.y,
          width: r.w,
          height: r.h,
          containerID: r.id,
          containerName: r.name,
        }),
    );

    const textObject = [
      new TextContainerProperty({
        xPosition: spec.capture.x,
        yPosition: spec.capture.y,
        width: spec.capture.w,
        height: spec.capture.h,
        borderWidth: 0,
        borderColor: 0,
        paddingLength: spec.capture.visibleHint ? 2 : 0,
        containerID: spec.capture.id,
        containerName: spec.capture.name,
        content: hintText,
        textColor: spec.capture.textColor,
        isEventCapture: 1,
      }),
    ];

    return {
      containerTotalNum: imageObject.length + textObject.length,
      textObject,
      imageObject,
    };
  }

  /** Step 1 of boot: attach native EvenAppBridge BEFORE reading native localStorage. */
  async attachHost(timeoutMs = 1200): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (this.bridge) return true;

    const hostLooksPresent =
      'EvenAppBridge' in window ||
      'evenAppBridge' in window ||
      navigator.userAgent.toLowerCase().includes('even');

    let timerId: number | undefined;
    try {
      const bridgePromise = waitForEvenAppBridge();
      bridgePromise.catch(() => {});
      const timeoutPromise = new Promise<null>((resolve) => {
        timerId = window.setTimeout(() => resolve(null), hostLooksPresent ? Math.max(timeoutMs, 3000) : 350);
      });
      const resolved = await Promise.race([bridgePromise, timeoutPromise]);
      if (timerId !== undefined) window.clearTimeout(timerId);
      if (!resolved) return false;
      this.bridge = resolved;
      return true;
    } catch {
      if (timerId !== undefined) window.clearTimeout(timerId);
      return false;
    }
  }

  /** Step 2 of boot: create startup page container and bind hardware listeners. */
  async initDisplay(
    corridor: Corridor,
    analysis: CorridorAnalysis,
    style: HudStyleId,
    actions: BridgeActions,
  ): Promise<boolean> {
    if (!this.bridge || this.closing) return false;
    if (this.initialized) return true;

    try {
      this.activeStyle = style;
      const frame = buildG2Frame(corridor, analysis, 'split', style);
      this.lastHint = frame.hint.text;

      const code = await this.bridge.createStartUpPageContainer(
        new CreateStartUpPageContainer(this.buildContainerPayload(style, frame.hint.text)),
      );
      if (code !== 0) {
        console.warn('[ShadowSeat] createStartUpPageContainer failed with code:', code);
        return false;
      }

      this.initialized = true;
      this.layoutGeneration++;
      this.committedHashes.clear();
      this.pendingById.clear();

      this.unsubscribe?.();
      this.unsubscribe = this.bridge.onEvenHubEvent(async (event) => {
        if (this.closing) return;
        const sys = event.sysEvent;
        const txt = event.textEvent;
        const target = sys ?? txt;
        if (!target) return;

        const eventType = target.eventType;
        const source = sys?.eventSource;

        if (eventType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
          actions.onExitRequested();
          await this.shutdown();
          return;
        }
        if (eventType === OsEventTypeList.SCROLL_TOP_EVENT) {
          actions.onCycleCorridor(-1);
          return;
        }
        if (eventType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
          actions.onCycleCorridor(1);
          return;
        }
        // Treat missing eventType as CLICK_EVENT when protobuf3 elides enum value 0 on a real textEvent or sourced sysEvent.
        const isClick =
          eventType === OsEventTypeList.CLICK_EVENT ||
          (eventType === undefined && (txt !== undefined || source !== undefined));
        if (isClick) {
          if (source === 1) {
            actions.onToggleMode();
          } else if (source === 3) {
            actions.onToggleFacing();
          } else {
            actions.onFlipDirection();
          }
        }
      });

      this.enqueueDirtyTiles(style, corridor, analysis, true);
      return true;
    } catch {
      return false;
    }
  }

  /** Backward-compatible convenience wrapper combining attachHost + initDisplay. */
  async connect(
    corridor: Corridor,
    analysis: CorridorAnalysis,
    style: HudStyleId,
    actions: BridgeActions,
    timeoutMs = 1200,
  ): Promise<boolean> {
    const ok = await this.attachHost(timeoutMs);
    if (!ok) return false;
    return this.initDisplay(corridor, analysis, style, actions);
  }

  async shutdown(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    this.layoutGeneration++;
    this.pendingById.clear();
    this.committedHashes.clear();
    this.initialized = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    try {
      await this.bridge?.shutDownPageContainer(1);
    } catch {
      // Ignore host shutdown errors
    }
  }

  async render(corridor: Corridor, analysis: CorridorAnalysis, style: HudStyleId): Promise<void> {
    this.desiredFrame = { corridor, analysis, style };
    if (!this.bridge || !this.initialized || this.closing) return;

    if (style !== this.activeStyle) {
      if (this.rebuilding) return; // Latest desiredFrame will be picked up once current rebuild finishes.
      await this.runRebuildLoop();
      return;
    }

    if (this.rebuilding) return;

    const frame = buildG2Frame(corridor, analysis, this.sourceMode, style);
    if (frame.hint.text !== this.lastHint) {
      this.lastHint = frame.hint.text;
      try {
        await this.bridge.textContainerUpgrade(
          new TextContainerUpgrade({
            containerID: getStyleSpec(style).capture.id,
            containerName: getStyleSpec(style).capture.name,
            content: frame.hint.text,
            textColor: frame.hint.textColor,
          }),
        );
      } catch (err) {
        console.warn('[ShadowSeat] textContainerUpgrade failed:', err);
      }
    }

    this.enqueueDirtyTiles(style, corridor, analysis, false);
  }

  private async runRebuildLoop(): Promise<void> {
    if (this.rebuilding) return;
    this.rebuilding = true;
    try {
      while (this.bridge && this.initialized && !this.closing && this.desiredFrame) {
        const target = this.desiredFrame;
        if (target.style === this.activeStyle) {
          this.enqueueDirtyTiles(target.style, target.corridor, target.analysis, false);
          break;
        }
        const frame = buildG2Frame(target.corridor, target.analysis, this.sourceMode, target.style);
        const genAttempt = this.layoutGeneration + 1;
        this.pendingById.clear();
        let ok = false;
        try {
          ok = await this.bridge.rebuildPageContainer(
            new RebuildPageContainer(this.buildContainerPayload(target.style, frame.hint.text)),
          );
        } catch (err) {
          console.warn('[ShadowSeat] rebuildPageContainer failed:', err);
          ok = false;
        }
        if (this.closing) break;
        if (!ok) {
          console.warn('[ShadowSeat] rebuildPageContainer returned false for style:', target.style);
          break;
        }
        this.layoutGeneration = genAttempt;
        this.activeStyle = target.style;
        this.lastHint = frame.hint.text;
        this.committedHashes.clear();

        // Push the latest desired state for the newly committed layout generation.
        const latest = this.desiredFrame ?? target;
        if (latest.style === this.activeStyle) {
          this.enqueueDirtyTiles(latest.style, latest.corridor, latest.analysis, true);
        }
      }
    } finally {
      this.rebuilding = false;
    }
  }

  private enqueueDirtyTiles(
    style: HudStyleId,
    corridor: Corridor,
    analysis: CorridorAnalysis,
    forceAll: boolean,
  ): void {
    if (!this.bridge || !this.initialized || this.closing || this.rebuilding) return;
    if (style !== this.activeStyle) return;

    const hashes = buildTileHashes(style, corridor, analysis);
    const allRendered = renderHudTiles(style, corridor, analysis);

    let added = 0;
    for (const tile of allRendered) {
      const nextHash = hashes[tile.id] ?? '';
      const existingPending = this.pendingById.get(tile.id);
      if (forceAll || (this.committedHashes.get(tile.id) !== nextHash && existingPending?.hash !== nextHash)) {
        // Merge by containerID instead of overwriting unrelated dirty tiles!
        this.pendingById.set(tile.id, { tile, hash: nextHash, gen: this.layoutGeneration, retries: 0 });
        added++;
      }
    }
    if (added === 0 && this.pendingById.size === 0) return;

    const nextSide =
      analysis.seatRecommendation === 'LEFT' || analysis.seatRecommendation === 'RIGHT'
        ? analysis.seatRecommendation
        : null;
    if (style === 'aisle' && this.lastWinnerSide && nextSide && this.lastWinnerSide !== nextSide) {
      this.clearFirstTileId = this.lastWinnerSide === 'LEFT' ? 1 : 2;
    } else {
      this.clearFirstTileId = null;
    }
    this.lastWinnerSide = nextSide;

    if (!this.pushing) void this.drainQueue();
  }

  private pickNextPending(): PendingEntry | null {
    const entries = [...this.pendingById.values()];
    if (entries.length === 0) return null;
    // On `aisle` with 2 dirty tiles, clear former winning edge first to avoid dual-chevron flash.
    if (this.activeStyle === 'aisle' && entries.length === 2 && this.clearFirstTileId !== null) {
      const hit = entries.find((e) => e.tile.id === this.clearFirstTileId);
      this.clearFirstTileId = null;
      if (hit) return hit;
    }
    return entries[0];
  }

  private async drainQueue(): Promise<void> {
    if (this.pushing) return;
    this.pushing = true;
    try {
      while (this.bridge && this.initialized && !this.closing && !this.rebuilding) {
        const entry = this.pickNextPending();
        if (!entry) break;
        this.pendingById.delete(entry.tile.id);
        if (entry.gen !== this.layoutGeneration) continue;

        let ok = false;
        try {
          const result = await this.bridge.updateImageRawData(
            new ImageRawDataUpdate({
              containerID: entry.tile.id,
              containerName: entry.tile.name,
              imageData: entry.tile.bytes,
            }),
          );
          ok =
            result === undefined ||
            result === ImageRawDataUpdateResult.success ||
            ImageRawDataUpdateResult.isSuccess(result);
        } catch (err) {
          console.warn('[ShadowSeat] updateImageRawData failed:', entry.tile.name, err);
          ok = false;
        }

        if (entry.gen !== this.layoutGeneration || this.closing) continue;

        if (ok) {
          // Only commit hash AFTER the host confirms delivery (unless a newer version is queued).
          if (!this.pendingById.has(entry.tile.id)) {
            this.committedHashes.set(entry.tile.id, entry.hash);
          }
        } else if (entry.retries < 2 && !this.pendingById.has(entry.tile.id)) {
          this.pendingById.set(entry.tile.id, { ...entry, retries: entry.retries + 1 });
          await new Promise((r) => window.setTimeout(r, 150));
        }

        if (this.pendingById.size > 0 && !this.rebuilding && !this.closing) {
          await new Promise((r) => window.setTimeout(r, 110));
        }
      }
    } finally {
      this.pushing = false;
    }
  }

  async loadStorage(key: string): Promise<string | null> {
    try {
      if (this.bridge) {
        const val = await this.bridge.getLocalStorage(key);
        if (val) return val;
      }
    } catch {
      // Fallback to browser localStorage
    }
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  async saveStorage(key: string, value: string): Promise<boolean> {
    let webOk = false;
    let bridgeOk = false;
    try {
      window.localStorage.setItem(key, value);
      webOk = true;
    } catch {
      webOk = false;
    }
    try {
      if (this.bridge) {
        bridgeOk = await this.bridge.setLocalStorage(key, value);
      }
    } catch {
      bridgeOk = false;
    }
    return webOk || bridgeOk;
  }
}
