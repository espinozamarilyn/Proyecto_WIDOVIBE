import { meetSocketService } from "./api/meet-socket.service";
import type { MeetParticipant, MeetSignalPayload } from "../types/meet.types";

type RemoteStreamHandler = (usuarioId: string, stream: MediaStream) => void;
type PeerStateHandler = (
  usuarioId: string,
  estado: RTCPeerConnectionState,
) => void;

/** Señalización WebRTC P2P en malla, pensada para reuniones pequeñas. */
export class MeetWebRtcService {
  private readonly peers = new Map<string, RTCPeerConnection>();
  private readonly pendingCandidates = new Map<string, RTCIceCandidateInit[]>();
  private readonly makingOffer = new Set<string>();
  private readonly ignoreOffer = new Set<string>();
  private codigo = "";
  private usuarioId = "";
  private streamLocal: MediaStream | null = null;
  private trackVideoLocal: MediaStreamTrack | null = null;
  private onRemoteStream: RemoteStreamHandler = () => undefined;
  private onPeerState: PeerStateHandler = () => undefined;

  private readonly alUnirsePeer = (data: { usuario?: MeetParticipant }) => {
    if (data?.usuario?.id && data.usuario.id !== this.usuarioId) {
      void this.crearPeer(data.usuario.id);
    }
  };

  private readonly alSalirPeer = (data: { usuarioId?: string }) => {
    if (data?.usuarioId) this.cerrarPeer(data.usuarioId);
  };

  private readonly alDesconectarPeer = (data: { usuarioId?: string }) => {
    if (data?.usuarioId) this.cerrarPeer(data.usuarioId);
  };

  private readonly alRecibirSeñal = (data: MeetSignalPayload) => {
    if (
      !data ||
      data.codigo !== this.codigo ||
      data.desdeUsuarioId === this.usuarioId
    )
      return;
    void this.procesarSeñal(data.desdeUsuarioId, data.señal);
  };

  preparar(
    codigo: string,
    usuarioId: string,
    stream: MediaStream | null,
    onRemoteStream: RemoteStreamHandler,
    onPeerState: PeerStateHandler,
  ): void {
    this.codigo = codigo;
    this.usuarioId = usuarioId;
    this.streamLocal = stream;
    this.trackVideoLocal =
      stream?.getVideoTracks().find((track) => track.readyState === "live") ??
      null;
    this.onRemoteStream = onRemoteStream;
    this.onPeerState = onPeerState;

    // Se registran los eventos antes de solicitar al servidor entrar a la sala.
    meetSocketService.on("meet:peer-joined", this.alUnirsePeer);
    meetSocketService.on("meet:peer-left", this.alSalirPeer);
    meetSocketService.on("meet:peer-disconnected", this.alDesconectarPeer);
    meetSocketService.on("meet:signal", this.alRecibirSeñal);
  }

  async prepararParticipantes(participantes: MeetParticipant[]): Promise<void> {
    for (const participante of participantes) {
      if (
        participante.id !== this.usuarioId &&
        participante.estado === "participando"
      ) {
        await this.crearPeer(participante.id);
      }
    }
  }

  /** Cierra conexiones antiguas conservando la sala, el stream y los listeners. */
  reiniciarPeers(): void {
    for (const usuarioId of [...this.peers.keys()]) this.cerrarPeer(usuarioId);
    this.pendingCandidates.clear();
    this.makingOffer.clear();
    this.ignoreOffer.clear();
  }

  private configuraciónRTC(): RTCConfiguration {
    const stunUrl =
      import.meta.env.PUBLIC_STUN_URL || "stun:stun.l.google.com:19302";
    const iceServers: RTCIceServer[] = [{ urls: stunUrl }];
    const turnUrl = import.meta.env.PUBLIC_TURN_URL;
    const turnUser = import.meta.env.PUBLIC_TURN_USERNAME;
    const turnCredential = import.meta.env.PUBLIC_TURN_CREDENTIAL;
    if (turnUrl && turnUser && turnCredential) {
      iceServers.push({
        urls: turnUrl,
        username: turnUser,
        credential: turnCredential,
      });
    }
    return { iceServers, iceCandidatePoolSize: 4 };
  }

  private async crearPeer(usuarioRemotoId: string): Promise<RTCPeerConnection> {
    const existente = this.peers.get(usuarioRemotoId);
    if (existente) return existente;

    const pc = new RTCPeerConnection(this.configuraciónRTC());
    this.peers.set(usuarioRemotoId, pc);

    pc.onnegotiationneeded = () => {
      void this.negociarPeer(usuarioRemotoId, pc);
    };
    pc.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.onRemoteStream(usuarioRemotoId, stream);
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        meetSocketService.enviarSeñal(
          this.codigo,
          usuarioRemotoId,
          event.candidate.toJSON(),
        );
      }
    };
    pc.onconnectionstatechange = () =>
      this.onPeerState(usuarioRemotoId, pc.connectionState);

    const audioTrack = this.streamLocal
      ?.getAudioTracks()
      .find((track) => track.readyState === "live");
    const videoTrack =
      this.trackVideoLocal?.readyState === "live" ? this.trackVideoLocal : null;

    if (audioTrack) pc.addTrack(audioTrack, this.streamLocal!);
    else pc.addTransceiver("audio", { direction: "recvonly" });

    if (videoTrack) {
      const videoStream = this.streamLocal?.getTracks().includes(videoTrack)
        ? this.streamLocal
        : new MediaStream([videoTrack]);
      pc.addTrack(videoTrack, videoStream!);
    } else {
      pc.addTransceiver("video", { direction: "recvonly" });
    }

    return pc;
  }

  /** Negociación perfecta: resuelve ofertas simultáneas con un par educado/determinista. */
  private async negociarPeer(
    usuarioRemotoId: string,
    pc: RTCPeerConnection,
  ): Promise<void> {
    if (pc.signalingState === "closed" || this.makingOffer.has(usuarioRemotoId))
      return;
    try {
      this.makingOffer.add(usuarioRemotoId);
      if (pc.signalingState !== "stable") return;
      await pc.setLocalDescription(await pc.createOffer());
      if (pc.localDescription) {
        meetSocketService.enviarSeñal(
          this.codigo,
          usuarioRemotoId,
          pc.localDescription.toJSON(),
        );
      }
    } catch (error) {
      console.error("No se pudo negociar el enlace multimedia:", error);
    } finally {
      this.makingOffer.delete(usuarioRemotoId);
    }
  }

  private async procesarSeñal(
    usuarioRemotoId: string,
    señal: RTCSessionDescriptionInit | RTCIceCandidateInit,
  ): Promise<void> {
    try {
      const pc = await this.crearPeer(usuarioRemotoId);
      const esDescripcion =
        "type" in señal && (señal.type === "offer" || señal.type === "answer");

      if (esDescripcion) {
        const descripcion = señal as RTCSessionDescriptionInit;
        const colisionOferta =
          descripcion.type === "offer" &&
          (this.makingOffer.has(usuarioRemotoId) ||
            pc.signalingState !== "stable");
        const soyPolite = this.usuarioId.localeCompare(usuarioRemotoId) > 0;

        if (colisionOferta && !soyPolite) {
          this.ignoreOffer.add(usuarioRemotoId);
          return;
        }
        if (colisionOferta && soyPolite) {
          await pc.setLocalDescription({ type: "rollback" });
        }

        this.ignoreOffer.delete(usuarioRemotoId);
        await pc.setRemoteDescription(new RTCSessionDescription(descripcion));
        const pendientes = this.pendingCandidates.get(usuarioRemotoId) ?? [];
        this.pendingCandidates.delete(usuarioRemotoId);
        for (const candidate of pendientes) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }

        if (descripcion.type === "offer") {
          await pc.setLocalDescription(await pc.createAnswer());
          if (pc.localDescription) {
            meetSocketService.enviarSeñal(
              this.codigo,
              usuarioRemotoId,
              pc.localDescription.toJSON(),
            );
          }
        }
      } else {
        if (this.ignoreOffer.has(usuarioRemotoId)) return;
        const candidate = señal as RTCIceCandidateInit;
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } else {
          const pendientes = this.pendingCandidates.get(usuarioRemotoId) ?? [];
          pendientes.push(candidate);
          this.pendingCandidates.set(usuarioRemotoId, pendientes);
        }
      }
    } catch (error) {
      console.error("Error al procesar señal WebRTC:", error);
    }
  }

  async actualizarStream(stream: MediaStream): Promise<void> {
    const videoTrack =
      stream.getVideoTracks().find((track) => track.readyState === "live") ??
      null;
    const compartiendoPantalla = Boolean(
      this.trackVideoLocal &&
      this.trackVideoLocal.readyState === "live" &&
      this.trackVideoLocal !== videoTrack &&
      !this.streamLocal?.getTracks().includes(this.trackVideoLocal),
    );

    this.streamLocal = stream;
    if (!compartiendoPantalla) this.trackVideoLocal = videoTrack;

    for (const pc of this.peers.values()) {
      const audio =
        stream.getAudioTracks().find((track) => track.readyState === "live") ??
        null;
      const video =
        this.trackVideoLocal?.readyState === "live"
          ? this.trackVideoLocal
          : null;

      for (const [kind, track] of [
        ["audio", audio],
        ["video", video],
      ] as const) {
        let transceiver = pc
          .getTransceivers()
          .find((item) => item.receiver.track.kind === kind);
        let sender =
          transceiver?.sender ??
          pc.getSenders().find((item) => item.track?.kind === kind);

        if (!sender && track) {
          const trackStream = stream.getTracks().includes(track)
            ? stream
            : new MediaStream([track]);
          sender = pc.addTrack(track, trackStream);
          transceiver = pc
            .getTransceivers()
            .find((item) => item.sender === sender);
        } else if (sender) {
          await sender.replaceTrack(track);
        }

        if (transceiver) {
          transceiver.direction = track ? "sendrecv" : "recvonly";
        }
      }
    }
  }

  async reemplazarVideo(track: MediaStreamTrack | null): Promise<void> {
    this.trackVideoLocal = track?.readyState === "live" ? track : null;
    for (const pc of this.peers.values()) {
      let transceiver = pc
        .getTransceivers()
        .find((item) => item.receiver.track.kind === "video");
      let sender =
        transceiver?.sender ??
        pc.getSenders().find((item) => item.track?.kind === "video");

      if (!sender && track) {
        const stream = this.streamLocal?.getTracks().includes(track)
          ? this.streamLocal
          : new MediaStream([track]);
        sender = pc.addTrack(track, stream!);
        transceiver = pc
          .getTransceivers()
          .find((item) => item.sender === sender);
      } else if (sender) {
        await sender.replaceTrack(track);
      }

      if (transceiver) {
        transceiver.direction = track ? "sendrecv" : "recvonly";
      }
    }
  }

  private cerrarPeer(usuarioId: string): void {
    const pc = this.peers.get(usuarioId);
    if (pc) {
      pc.onnegotiationneeded = null;
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
    }
    this.peers.delete(usuarioId);
    this.pendingCandidates.delete(usuarioId);
    this.makingOffer.delete(usuarioId);
    this.ignoreOffer.delete(usuarioId);
    this.onPeerState(usuarioId, "closed");
  }

  cerrar(): void {
    meetSocketService.off("meet:peer-joined", this.alUnirsePeer);
    meetSocketService.off("meet:peer-left", this.alSalirPeer);
    meetSocketService.off("meet:peer-disconnected", this.alDesconectarPeer);
    meetSocketService.off("meet:signal", this.alRecibirSeñal);
    this.reiniciarPeers();
    this.codigo = "";
    this.usuarioId = "";
    this.streamLocal = null;
    this.trackVideoLocal = null;
  }
}
