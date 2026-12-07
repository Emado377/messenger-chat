import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { Avatar } from './Avatar';

export interface ActiveCallSession {
  direction: 'outgoing' | 'incoming';
  callType: 'audio' | 'video';
  peerId: string;
  peerName: string;
  peerColor: string;
  conversationId: string;
  offer?: RTCSessionDescriptionInit;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function CallModal({
  socket,
  session,
  onClose,
}: {
  socket: Socket;
  session: ActiveCallSession;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected'>(
    session.direction === 'incoming' ? 'ringing' : 'connecting'
  );
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(session.callType === 'video');
  const [error, setError] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  function cleanup() {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    pcRef.current?.close();
    pcRef.current = null;
  }

  async function initPeerConnection() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: session.callType === 'video',
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
      setStatus('connected');
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('call:ice-candidate', {
          toUserId: session.peerId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    return pc;
  }

  useEffect(() => {
    let active = true;

    async function startOutgoing() {
      try {
        const pc = await initPeerConnection();
        if (!active) return;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('call:offer', {
          toUserId: session.peerId,
          conversationId: session.conversationId,
          offer,
          callType: session.callType,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Camera/microphone permission required');
      }
    }

    if (session.direction === 'outgoing') {
      startOutgoing();
    }

    const onAnswered = async (data: { answer: RTCSessionDescriptionInit }) => {
      const pc = pcRef.current;
      if (!pc) return;
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
      for (const cand of pendingCandidatesRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      pendingCandidatesRef.current = [];
      setStatus('connected');
    };

    const onIceCandidate = async (data: { candidate: RTCIceCandidateInit }) => {
      const pc = pcRef.current;
      if (pc && pc.remoteDescription) {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
      } else {
        pendingCandidatesRef.current.push(data.candidate);
      }
    };

    const onEnded = () => {
      cleanup();
      onClose();
    };

    socket.on('call:answered', onAnswered);
    socket.on('call:ice-candidate', onIceCandidate);
    socket.on('call:rejected', onEnded);
    socket.on('call:ended', onEnded);

    return () => {
      active = false;
      socket.off('call:answered', onAnswered);
      socket.off('call:ice-candidate', onIceCandidate);
      socket.off('call:rejected', onEnded);
      socket.off('call:ended', onEnded);
      cleanup();
    };
  }, []);

  async function acceptIncoming() {
    if (!session.offer) return;
    try {
      setStatus('connecting');
      const pc = await initPeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
      for (const cand of pendingCandidatesRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      pendingCandidatesRef.current = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('call:answer', { toUserId: session.peerId, answer });
      setStatus('connected');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to access microphone/camera');
    }
  }

  function hangUp() {
    if (status === 'ringing' && session.direction === 'incoming') {
      socket.emit('call:reject', { toUserId: session.peerId });
    } else {
      socket.emit('call:end', { toUserId: session.peerId });
    }
    cleanup();
    onClose();
  }

  function toggleMic() {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setMicOn(track.enabled);
    }
  }

  function toggleCam() {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setCamOn(track.enabled);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md">
      <div className="relative flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-slate-900 text-white shadow-2xl">
        <div className="relative flex h-96 items-center justify-center bg-slate-950">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className={`h-full w-full object-cover ${
              session.callType === 'video' && status === 'connected' ? 'block' : 'hidden'
            }`}
          />

          {(session.callType === 'audio' || status !== 'connected') && (
            <div className="flex flex-col items-center gap-3 text-center">
              <Avatar name={session.peerName} color={session.peerColor} size="xl" />
              <h3 className="text-xl font-bold">{session.peerName}</h3>
              <p className="text-sm text-slate-400">
                {error
                  ? error
                  : status === 'ringing'
                    ? `Incoming ${session.callType} call...`
                    : status === 'connecting'
                      ? 'Calling...'
                      : 'Connected (Audio)'}
              </p>
            </div>
          )}

          {session.callType === 'video' && (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-4 right-4 h-28 w-40 rounded-2xl border border-white/20 object-cover shadow-lg"
            />
          )}
        </div>

        <div className="flex items-center justify-center gap-4 bg-slate-900 py-5">
          {status === 'ringing' && session.direction === 'incoming' ? (
            <>
              <button
                type="button"
                onClick={acceptIncoming}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-white hover:bg-emerald-400"
                title="Accept Call"
              >
                <Phone className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={hangUp}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-500"
                title="Decline"
              >
                <PhoneOff className="h-5 w-5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMic}
                className={`flex h-12 w-12 items-center justify-center rounded-full ${
                  micOn ? 'bg-slate-800 hover:bg-slate-700' : 'bg-red-600'
                }`}
                title="Toggle Microphone"
              >
                {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
              </button>

              {session.callType === 'video' && (
                <button
                  type="button"
                  onClick={toggleCam}
                  className={`flex h-12 w-12 items-center justify-center rounded-full ${
                    camOn ? 'bg-slate-800 hover:bg-slate-700' : 'bg-red-600'
                  }`}
                  title="Toggle Camera"
                >
                  {camOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
                </button>
              )}

              <button
                type="button"
                onClick={hangUp}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 hover:bg-red-500"
                title="End Call"
              >
                <PhoneOff className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
