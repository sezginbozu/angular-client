import { computed, inject, Injectable, OnDestroy, signal } from '@angular/core';
import { chatSocketUrl } from '@soci-all-ize/chat';

interface Member {
  id: string;
  username: string;
}

interface Peer {
  connection: RTCPeerConnection;
  candidates: RTCIceCandidateInit[];
  audio: HTMLAudioElement;
  video?: RTCRtpSender;
}

type Description = { type: 'offer' | 'answer'; sdp: string };
type SignalPayload = { description: Description } | { candidate: RTCIceCandidateInit };
type RoomEvent =
  | { type: 'ready'; members: Member[]; iceServers: RTCIceServer[] }
  | { type: 'joined'; member: Member }
  | { type: 'left'; id: string }
  | { type: 'signal'; from: string; payload: SignalPayload };

@Injectable()
export class LiveAudioRoom implements OnDestroy {
  private socket?: WebSocket;
  private microphone?: MediaStream;
  private readonly peers = new Map<string, Peer>();
  private iceServers: RTCIceServer[] = [];
  private timeout?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private generation = 0;

  private readonly phase = signal<'idle' | 'microphone' | 'connecting' | 'joined'>('idle');
  readonly members = signal<Member[]>([]);
  readonly states = signal<Record<string, RTCPeerConnectionState>>({});
  readonly muted = signal(false);
  readonly camera = signal<MediaStream | null>(null);
  readonly cameraBusy = signal(false);
  readonly cameraError = signal('');
  readonly remoteVideo = signal<Partial<Record<string, MediaStream>>>({});
  readonly playbackBlocked = signal(false);
  readonly error = signal('');
  readonly busy = computed(() => this.phase() === 'microphone' || this.phase() === 'connecting');
  readonly joined = computed(() => this.phase() === 'joined');
  readonly status = computed(() => {
    switch (this.phase()) {
      case 'microphone': return 'Waiting for microphone permission…';
      case 'connecting': return 'Connecting to the call…';
      case 'joined': return this.members().length ? 'In call' : 'Waiting for others to join…';
      default: return '';
    }
  });

  async join(conversationId: string, video = false): Promise<void> {
    if (this.phase() !== 'idle') return;
    this.error.set('');
    if (!window.isSecureContext) {
      this.error.set('Open this app over trusted HTTPS to use your microphone. HTTP works only on localhost on this device.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      this.error.set('This browser does not provide microphone access and WebRTC. Open the app in a browser that supports live audio.');
      return;
    }

    const generation = ++this.generation;
    this.phase.set('microphone');
    try {
      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: video ? { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } } : false,
      });
      if (generation !== this.generation) {
        microphone.getTracks().forEach(track => track.stop());
        return;
      }
      this.microphone = new MediaStream(microphone.getAudioTracks());
      if (video) {
        const camera = new MediaStream(microphone.getVideoTracks());
        this.camera.set(camera);
        camera.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (this.camera() === camera) this.stopCamera();
        });
      }
      for (const track of microphone.getAudioTracks()) {
        track.addEventListener('ended', () => {
          if (generation === this.generation) this.fail('Your microphone disconnected. Check your device and rejoin.');
        });
      }
      this.connect(conversationId, video);
    } catch (error) {
      if (generation !== this.generation) return;
      this.fail(this.microphone ? 'Could not connect to the call service.' :
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Allow access to your microphone and, for video calls, your camera, then try again.'
          : 'Could not open your microphone. Check your audio input and try again.');
    }
  }

  leave(): void {
    this.generation++;
    clearTimeout(this.timeout);
    clearInterval(this.heartbeat);
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    for (const id of this.peers.keys()) this.closePeer(id);
    this.stopCamera();
    this.cameraBusy.set(false);
    this.cameraError.set('');
    this.microphone?.getTracks().forEach(track => track.stop());
    this.microphone = undefined;
    this.members.set([]);
    this.states.set({});
    this.muted.set(false);
    this.playbackBlocked.set(false);
    this.phase.set('idle');
  }

  ngOnDestroy(): void {
    this.leave();
  }

  toggleMute(): void {
    this.muted.update(muted => !muted);
    this.microphone?.getAudioTracks().forEach(track => track.enabled = !this.muted());
  }

  enablePlayback(): void {
    this.playbackBlocked.set(false);
    for (const peer of this.peers.values()) this.play(peer);
  }

  async toggleCamera(): Promise<void> {
    if (!this.joined() || this.cameraBusy()) return;
    this.cameraError.set('');
    if (this.camera()) {
      this.stopCamera();
      return;
    }

    const generation = this.generation;
    this.cameraBusy.set(true);
    try {
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } },
        audio: false,
      });
      if (generation !== this.generation) {
        camera.getTracks().forEach(track => track.stop());
        return;
      }
      const track = camera.getVideoTracks()[0];
      this.camera.set(camera);
      track.addEventListener('ended', () => {
        if (this.camera() !== camera) return;
        this.stopCamera();
        this.cameraError.set('Your camera disconnected. Turn it on again to retry.');
      });
      await Promise.all([...this.peers.values()].map(peer => this.shareCamera(peer)));
    } catch {
      if (generation === this.generation) {
        this.stopCamera();
        this.cameraError.set('Could not open your camera. Check browser permissions and camera availability.');
      }
    } finally {
      if (generation === this.generation) this.cameraBusy.set(false);
    }
  }

  private stopCamera(): void {
    this.camera()?.getTracks().forEach(track => track.stop());
    this.camera.set(null);
    for (const peer of this.peers.values()) void this.shareCamera(peer);
  }

  private async shareCamera(peer: Peer): Promise<void> {
    const track = this.camera()?.getVideoTracks()[0] ?? null;
    try {
      await peer.video?.replaceTrack(track);
    } catch {
      if (track && this.camera()?.getVideoTracks()[0] === track && peer.connection.signalingState !== 'closed') {
        this.cameraError.set('Could not share video with everyone. Turn your camera off and on to retry.');
      }
    }
  }

  private connect(conversationId: string, video: boolean): void {
    this.phase.set('connecting');
    const url = chatSocketUrl('/api/chat/audio/socket');
    url.searchParams.set('conversationId', conversationId);
    url.searchParams.set('mode', video ? 'video' : 'audio');
    const socket = new WebSocket(url);
    this.socket = socket;
    this.timeout = setTimeout(() => this.fail('The call service did not respond. Try joining again.'), 10_000);

    let pending = Promise.resolve();
    socket.addEventListener('message', ({ data }) => {
      pending = pending.then(async () => {
        if (this.socket === socket) await this.receive(socket, JSON.parse(data));
      }).catch(() => {
        if (this.socket === socket) this.fail('Could not set up audio. Try joining again.');
      });
    });
    socket.addEventListener('close', event => {
      if (this.socket !== socket) return;
      const message = event.code === 1008 ? event.reason || 'You no longer have access to this call.' :
        this.joined() ? 'Disconnected from the call. Join again to reconnect.' :
          'Could not join the call. Check that the call service is running and try again.';
      this.fail(message);
    });
  }

  private async receive(socket: WebSocket, event: RoomEvent): Promise<void> {
    switch (event.type) {
      case 'ready':
        clearTimeout(this.timeout);
        this.iceServers = event.iceServers;
        this.members.set(event.members);
        this.phase.set('joined');
        this.heartbeat = setInterval(() => this.send(socket, { type: 'ping' }), 15_000);
        // Only the newcomer offers, once per existing room member.
        for (const member of event.members) {
          if (this.socket !== socket) return;
          await this.negotiate(socket, member.id, async peer => {
            const { connection } = peer;
            peer.video = connection.addTransceiver('video', { direction: 'sendrecv' }).sender;
            await this.shareCamera(peer);
            await connection.setLocalDescription(await connection.createOffer());
            this.sendDescription(socket, member.id, connection);
          });
        }
        break;
      case 'joined':
        this.members.update(members => [...members, event.member]);
        break;
      case 'left':
        this.closePeer(event.id);
        this.members.update(members => members.filter(member => member.id !== event.id));
        this.states.update(states => {
          const next = { ...states };
          delete next[event.id];
          return next;
        });
        break;
      case 'signal': {
        if (!this.members().some(member => member.id === event.from)) return;
        const { payload } = event;
        await this.negotiate(socket, event.from, async peer => {
          const { connection, candidates } = peer;
          if ('description' in payload) {
            await connection.setRemoteDescription(payload.description);
            for (const candidate of candidates.splice(0)) await connection.addIceCandidate(candidate);
            if (payload.description.type === 'offer') {
              const video = connection.getTransceivers().find(item => item.receiver.track.kind === 'video');
              if (video) {
                video.direction = 'sendrecv';
                peer.video = video.sender;
                await this.shareCamera(peer);
              }
              await connection.setLocalDescription(await connection.createAnswer());
              this.sendDescription(socket, event.from, connection);
            }
          } else if (connection.remoteDescription) {
            await connection.addIceCandidate(payload.candidate);
          } else {
            candidates.push(payload.candidate);
          }
        });
        break;
      }
    }
  }

  private async negotiate(socket: WebSocket, id: string, work: (peer: Peer) => Promise<void>): Promise<void> {
    if (this.states()[id] === 'failed') return;
    try {
      await work(this.peers.get(id) ?? this.openPeer(socket, id));
    } catch {
      if (this.socket !== socket) return;
      this.closePeer(id);
      this.states.update(states => ({ ...states, [id]: 'failed' }));
    }
  }

  private openPeer(socket: WebSocket, id: string): Peer {
    const connection = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer: Peer = { connection, candidates: [], audio: new Audio() };
    this.peers.set(id, peer);
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) this.send(socket, { type: 'signal', to: id, payload: { candidate: candidate.toJSON() } });
    };
    connection.ontrack = ({ track }) => {
      if (track.kind === 'video') {
        const stream = new MediaStream([track]);
        const updateVideo = () => {
          if (this.peers.get(id) !== peer) return;
          this.remoteVideo.update(streams => ({ ...streams, [id]: track.muted ? undefined : stream }));
        };
        track.addEventListener('mute', updateVideo);
        track.addEventListener('unmute', updateVideo);
        updateVideo();
        return;
      }
      peer.audio.srcObject = new MediaStream([track]);
      this.play(peer);
    };
    connection.onconnectionstatechange = () => {
      if (this.peers.get(id) === peer) this.states.update(states => ({ ...states, [id]: connection.connectionState }));
    };
    const microphone = this.microphone;
    if (microphone) {
      for (const track of microphone.getAudioTracks()) connection.addTrack(track, microphone);
    }
    return peer;
  }

  private play(peer: Peer): void {
    if (!peer.audio.srcObject) return;
    void peer.audio.play().catch(() => {
      if (peer.audio.srcObject) this.playbackBlocked.set(true);
    });
  }

  private closePeer(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    this.remoteVideo.update(streams => {
      const next = { ...streams };
      delete next[id];
      return next;
    });
    peer.connection.ontrack = null;
    peer.connection.close();
    peer.audio.pause();
    peer.audio.srcObject = null;
  }

  private sendDescription(socket: WebSocket, id: string, connection: RTCPeerConnection): void {
    this.send(socket, { type: 'signal', to: id, payload: { description: connection.localDescription } });
  }

  private send(socket: WebSocket, message: object): void {
    if (this.socket === socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  private fail(message: string): void {
    this.leave();
    this.error.set(message);
  }
}
