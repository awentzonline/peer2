import type { Transport } from '@peer/net';
import type { Signal } from './introduction.ts';
import type { IceServer } from './signaling.ts';

/** The only text that travels; everything of the game is binary. */
const FAREWELL = 'farewell';

/**
 * One WebRTC connection with two data channels: one that never loses anything, and one that
 * never waits. Both sides create the channels with fixed ids, so neither has to announce them.
 */
export class RtcTransport implements Transport {
  readonly ordered = false;
  onPacket: Transport['onPacket'] = null;
  onClose: Transport['onClose'] = null;
  /** The other side left for good. `onClose` follows. */
  onFarewell: (() => void) | null = null;
  /** Resolves once both channels are open; rejects if the connection fails first. */
  readonly ready: Promise<void>;
  readonly #connection: RTCPeerConnection;
  readonly #reliable: RTCDataChannel;
  readonly #fast: RTCDataChannel;
  readonly #sendSignal: (signal: Signal) => void;
  #closed = false;

  constructor(iceServers: IceServer[], sendSignal: (signal: Signal) => void) {
    this.#sendSignal = sendSignal;
    this.#connection = new RTCPeerConnection({ iceServers });
    this.#connection.onicecandidate = ({ candidate }) => {
      if (candidate) sendSignal({ candidate: candidate.toJSON() });
    };
    this.#reliable = this.#connection.createDataChannel('reliable', { negotiated: true, id: 0 });
    this.#fast = this.#connection.createDataChannel('fast', {
      negotiated: true,
      id: 1,
      ordered: false,
      maxRetransmits: 0,
    });

    const channels = [this.#reliable, this.#fast];
    this.ready = new Promise((resolve, reject) => {
      const lost = () => {
        reject(new Error('Could not reach the other player'));
        this.#lost();
      };
      for (const channel of channels) {
        channel.binaryType = 'arraybuffer';
        channel.onmessage = ({ data }) => {
          if (data instanceof ArrayBuffer) this.onPacket?.(new Uint8Array(data));
          else if (data === FAREWELL) {
            this.onFarewell?.();
            this.#lost(true);
          }
        };
        channel.onopen = () => {
          if (channels.every(({ readyState }) => readyState === 'open')) resolve();
        };
        channel.onclose = lost;
      }
      this.#connection.onconnectionstatechange = () => {
        if (this.#connection.connectionState === 'failed') lost();
      };
    });
    this.ready.catch(() => {}); // not everybody waits for it
  }

  get bufferedBytes(): number {
    return this.#reliable.bufferedAmount + this.#fast.bufferedAmount;
  }

  /** The guest calls this to start; everything else follows from the signals. */
  async offer(): Promise<void> {
    await this.#connection.setLocalDescription();
    this.#sendDescription();
  }

  async receiveSignal({ description, candidate }: Signal): Promise<void> {
    if (description) {
      await this.#connection.setRemoteDescription(description);
      if (description.type !== 'offer') return;
      await this.#connection.setLocalDescription();
      this.#sendDescription();
    } else if (candidate) {
      await this.#connection.addIceCandidate(candidate);
    }
  }

  send(packet: Uint8Array<ArrayBuffer>, reliable: boolean): void {
    const channel = reliable ? this.#reliable : this.#fast;
    if (channel.readyState === 'open') channel.send(packet);
  }

  close(leaving: boolean): void {
    this.#closed = true;
    if (leaving && this.#reliable.readyState === 'open') this.#reliable.send(FAREWELL);
    this.#reliable.close(); // sends what is still waiting, such as the reason
    this.#fast.close();
    setTimeout(() => this.#connection.close(), 500);
  }

  #sendDescription(): void {
    const description = this.#connection.localDescription;
    if (description) this.#sendSignal({ description: description.toJSON() });
  }

  #lost(left = false): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#connection.close();
    this.onClose?.(left);
  }
}
