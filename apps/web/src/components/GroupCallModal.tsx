import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Users, Video, VideoOff } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { Avatar } from './Avatar';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

interface PeerStream {
  userId: string;
  name: string;
  stream?: MediaStream;
}

function RemoteVideoTile({
  peer,
  isVideo,
}: {
  peer: PeerStream;
  isVideo: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current && peer.stream) {
      videoRef.current.srcObject = peer.stream;
    }
  }, [peer.stream]);

  return (
    <div className="relative flex h-56 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-slate-950">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`h-full w-full object-cover ${isVideo && peer.stream ? 'block' : 'hidden'}`}
      />
      {(!isVideo || !peer.stream) && (
        <div className="flex flex-col items-center gap-2">
          <Avatar name={peer.name} color="#8b5cf6" size="lg" />
          <span className="text-sm font-semibold text-white">{peer.name}</span>
        </div>
      )}
      <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-0.5 text-xs text-white">
        {peer.name}
      </span>
    </div>
  );
}

export function GroupCallModal({
  socket,
  conversationId,
  groupName,
  myName,
  callType,
  onClose,
}: {
  socket: Socket;
  conversationId: string;
  groupName: string;
  myName: string;
  callType: 'audio' | 'video';
  onClose: () => void;
}) {
  const [peers, setPeers] = useState<PeerStream[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(callType === 'video');
  const [error, setError] = useState<string | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());

  function createPeerConnection(peerId: string, peerName: string) {
    const existing = pcsRef.current.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcsRef.current.set(peerId, pc);

    localStreamRef.current?.getTracks().forEach((track) => {
      if (localStreamRef.current) pc.addTrack(track, localStreamRef.current);
    });

    pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (!stream) return;
      setPeers((prev) =>
        prev.some((p) => p.userId === peerId)
          ? prev.map((p) => (p.userId === peerId ? { ...p, stream } : p))
          : [...prev, { userId: peerId, name: peerName, stream }]
      );
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('group-call:signal', {
          conversationId,
          toUserId: peerId,
          signal: { candidate: event.candidate.toJSON() },
        });
      }
    };

    setPeers((prev) =>
      prev.some((p) => p.userId === peerId) ? prev : [...prev, { userId: peerId, name: peerName }]
    );
    return pc;
  }

  useEffect(() => {
    let active = true;

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === 'video',
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        socket.emit('group-call:join', { conversationId, callType });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Microphone/camera access required');
      }
    }

    start();

    const onPeers = async (data: {
      conversationId: string;
      peers: Array<{ userId: string; name: string }>;
    }) => {
      if (data.conversationId !== conversationId) return;
      for (const p of data.peers) {
        const pc = createPeerConnection(p.userId, p.name);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('group-call:signal', {
          conversationId,
          toUserId: p.userId,
          signal: { sdp: offer },
        });
      }
    };

    const onUserJoined = (data: {
      conversationId: string;
      participant: { userId: string; name: string };
    }) => {
      if (data.conversationId !== conversationId) return;
      createPeerConnection(data.participant.userId, data.participant.name);
    };

    const onSignal = async (data: {
      conversationId: string;
      fromUserId: string;
      fromName: string;
      signal: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    }) => {
      if (data.conversationId !== conversationId) return;
      const pc = createPeerConnection(data.fromUserId, data.fromName);
      if (data.signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(data.signal.sdp));
        if (data.signal.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('group-call:signal', {
            conversationId,
            toUserId: data.fromUserId,
            signal: { sdp: answer },
          });
        }
      } else if (data.signal.candidate && pc.remoteDescription) {
        await pc.addIceCandidate(new RTCIceCandidate(data.signal.candidate)).catch(() => {});
      }
    };

    const onUserLeft = (data: { conversationId: string; userId: string }) => {
      if (data.conversationId !== conversationId) return;
      pcsRef.current.get(data.userId)?.close();
      pcsRef.current.delete(data.userId);
      setPeers((prev) => prev.filter((p) => p.userId !== data.userId));
    };

    socket.on('group-call:peers', onPeers);
    socket.on('group-call:user-joined', onUserJoined);
    socket.on('group-call:signal', onSignal);
    socket.on('group-call:user-left', onUserLeft);

    return () => {
      active = false;
      socket.emit('group-call:leave', { conversationId });
      socket.off('group-call:peers', onPeers);
      socket.off('group-call:user-joined', onUserJoined);
      socket.off('group-call:signal', onSignal);
      socket.off('group-call:user-left', onUserLeft);
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      pcsRef.current.forEach((pc) => pc.close());
      pcsRef.current.clear();
    };
  }, [conversationId, callType, socket]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md">
      <div className="flex w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-slate-900 text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-blue-400" />
            <span className="font-bold">{groupName}</span>
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs">
              {peers.length + 1} in call
            </span>
          </div>
          {error && <span className="text-xs text-red-400">{error}</span>}
        </div>

        <div className="grid max-h-[65vh] grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2">
          <div className="relative flex h-56 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-slate-950">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full object-cover ${callType === 'video' ? 'block' : 'hidden'}`}
            />
            {callType === 'audio' && (
              <div className="flex flex-col items-center gap-2">
                <Avatar name={myName} color="#0084ff" size="lg" />
                <span className="text-sm font-semibold">{myName} (You)</span>
              </div>
            )}
            <span className="absolute bottom-2 left-2 rounded-full bg-black/60 px-2.5 py-0.5 text-xs">
              {myName} (You)
            </span>
          </div>

          {peers.map((peer) => (
            <RemoteVideoTile key={peer.userId} peer={peer} isVideo={callType === 'video'} />
          ))}
        </div>

        <div className="flex items-center justify-center gap-4 border-t border-white/10 py-4">
          <button
            type="button"
            onClick={toggleMic}
            className={`flex h-12 w-12 items-center justify-center rounded-full ${
              micOn ? 'bg-slate-800 hover:bg-slate-700' : 'bg-red-600'
            }`}
          >
            {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
          </button>

          {callType === 'video' && (
            <button
              type="button"
              onClick={toggleCam}
              className={`flex h-12 w-12 items-center justify-center rounded-full ${
                camOn ? 'bg-slate-800 hover:bg-slate-700' : 'bg-red-600'
              }`}
            >
              {camOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 hover:bg-red-500"
            title="Leave Call"
          >
            <PhoneOff className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
