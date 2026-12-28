import {
  type ClientMessage,
  GameHost,
  type SignalClientMessage,
  type SignalServerMessage,
  TICK_RATE,
} from '@peer/shared';
import { openSocket, type Session, type SessionEvents } from './session.ts';

/** Contents of a relayed signal: one of the two is set. */
interface Signal {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}
type SendSignal = (signal: Signal) => void;

const iceUrl = import.meta.env.VITE_ICE_URL;
const rtcConfig: RTCConfiguration = iceUrl ? { iceServers: [{ urls: iceUrl }] } : {};

function createConnection(sendSignal: SendSignal): RTCPeerConnection {
  const connection = new RTCPeerConnection(rtcConfig);
  connection.onicecandidate = ({ candidate }) => {
    if (candidate) sendSignal({ candidate: candidate.toJSON() });
  };
  return connection;
}

/**
 * Star topology: the first peer in a room runs the GameHost in its browser, and every other
 * peer opens one data channel to it. The signaling socket doubles as room membership.
 */
export function joinP2P(room: string, events: SessionEvents): Session {
  const socket = openSocket('signal', room);
  const signalTo = (to: string): SendSignal => {
    return (data) =>
      socket.send(JSON.stringify({ t: 'signal', to, data } satisfies SignalClientMessage));
  };

  let role: Role | undefined;
  socket.onmessage = ({ data }) => {
    const message: SignalServerMessage = JSON.parse(data);
    if (message.t === 'joined') {
      role =
        message.id === message.hostId
          ? startHost(message.id, signalTo, events)
          : startGuest(signalTo(message.hostId), events);
    } else if (message.t === 'signal') {
      role?.onSignal(message.from, message.data as Signal).catch((error: unknown) => {
        console.error('signaling failed', error);
      });
    } else {
      role?.onPeerLeft(message.id);
    }
  };
  socket.onclose = () => {
    role?.stop();
    role = undefined;
    events.onStatus('Disconnected');
  };

  return { sendInput: (input) => role?.send({ t: 'input', input }) };
}

interface Role {
  onSignal(from: string, signal: Signal): Promise<void>;
  onPeerLeft(id: string): void;
  send(message: ClientMessage): void;
  stop(): void;
}

function startHost(
  ownId: string,
  signalTo: (to: string) => SendSignal,
  events: SessionEvents,
): Role {
  const host = new GameHost();
  const connections = new Map<string, RTCPeerConnection>();
  host.connect(ownId, events.onMessage);
  const timer = setInterval(() => host.tick(), 1000 / TICK_RATE);
  events.onStatus('Hosting (p2p)');

  function accept(id: string): RTCPeerConnection {
    const connection = createConnection(signalTo(id));
    connections.set(id, connection);
    connection.ondatachannel = ({ channel }) => {
      channel.onopen = () =>
        host.connect(id, (message) => {
          if (channel.readyState === 'open') channel.send(JSON.stringify(message));
        });
      channel.onmessage = ({ data }) => host.receive(id, String(data));
      channel.onclose = () => host.disconnect(id);
    };
    return connection;
  }

  return {
    async onSignal(from, { description, candidate }) {
      const connection = connections.get(from) ?? accept(from);
      if (description) {
        await connection.setRemoteDescription(description);
        const answer = await connection.createAnswer();
        await connection.setLocalDescription(answer);
        signalTo(from)({ description: answer });
      } else if (candidate) {
        await connection.addIceCandidate(candidate);
      }
    },
    onPeerLeft(id) {
      connections.get(id)?.close();
      connections.delete(id);
      host.disconnect(id);
    },
    send: (message) => host.receive(ownId, JSON.stringify(message)),
    stop() {
      clearInterval(timer);
      for (const connection of connections.values()) connection.close();
    },
  };
}

function startGuest(sendSignal: SendSignal, events: SessionEvents): Role {
  const connection = createConnection(sendSignal);
  const channel = connection.createDataChannel('game');
  channel.onopen = () => events.onStatus('Connected to host (p2p)');
  channel.onclose = () => events.onStatus('Disconnected');
  channel.onmessage = ({ data }) => events.onMessage(JSON.parse(data));
  connection.onconnectionstatechange = () => {
    if (connection.connectionState === 'failed') events.onStatus('Could not reach the host');
  };
  connection.onnegotiationneeded = async () => {
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    sendSignal({ description: offer });
  };

  return {
    async onSignal(_from, { description, candidate }) {
      if (description) await connection.setRemoteDescription(description);
      else if (candidate) await connection.addIceCandidate(candidate);
    },
    onPeerLeft() {},
    send(message) {
      if (channel.readyState === 'open') channel.send(JSON.stringify(message));
    },
    stop: () => connection.close(),
  };
}
