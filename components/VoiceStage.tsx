import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { Channel, User, Track, MusicState } from '../types';
import { Icons } from './Icons';
import { translations } from '../translations';
import { backend, MOCK_TRACKS } from '../services/backend';

interface VoiceStageProps {
  lang: 'en' | 'ru';
  channel: Channel;
  currentUser: User;
  onLeave: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  collapsed?: boolean;
}

const VoiceTimer: React.FC<{ channelId: string; lang: 'en' | 'ru' }> = ({ channelId, lang }) => {
  const [elapsed, setElapsed] = useState<string>('00:00');
  
  useEffect(() => {
    const update = () => {
      const start = backend.getVoiceSessionStart(channelId);
      if (!start) {
        setElapsed('00:00');
        return;
      }
      const diff = Math.floor((Date.now() - start) / 1000);
      const m = Math.floor(diff / 60);
      const s = diff % 60;
      setElapsed(`${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
    };
    
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [channelId]);

  return (
    <div className="flex items-center space-x-2 bg-black/40 px-3 py-1 rounded-full border border-white/5">
       <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></span>
       <span className="text-xs font-mono font-bold text-gray-300">{elapsed}</span>
    </div>
  );
};

type PeerState = {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  negotiationLock: Promise<void>;
  audioSender: RTCRtpSender;
  videoSender: RTCRtpSender;
};

const normalizeThresholdDb = (value?: number) => {
  if (value === undefined || value === null) return -50;
  if (value >= 0) return -80 + (value / 100) * 60;
  return value;
};

export const VoiceStage: React.FC<VoiceStageProps> = ({ lang, channel, currentUser, onLeave, isMuted, onToggleMute, collapsed }) => {
  const [videoOn, setVideoOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewMode, setViewMode] = useState<'AUTO' | 'OFF' | 'SINGLE' | 'GRID'>('AUTO');
  const [selectedSharerId, setSelectedSharerId] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [userVolumes, setUserVolumes] = useState<Record<string, number>>({});
  const [participants, setParticipants] = useState<User[]>(backend.getVoiceParticipants(channel.id));
  const [voiceStateTick, setVoiceStateTick] = useState(0);
  
  const [musicState, setMusicState] = useState<MusicState>(backend.getVoiceMusicState(channel.id));
  const [localMusicVolume, setLocalMusicVolume] = useState(50);
  const [showMusicMenu, setShowMusicMenu] = useState(false);
  const [musicLinkInput, setMusicLinkInput] = useState('');
  const [isMusicBusy, setIsMusicBusy] = useState(false);
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const screenRef = useRef<HTMLVideoElement>(null);
  const screenContainerRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioContainerRef = useRef<HTMLDivElement>(null);
  const audioUnlockRef = useRef(false);

  const peerStatesRef = useRef<Map<string, PeerState>>(new Map());
  const remoteAudioStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteVideoStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const iceQueueRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const remoteAudioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const localAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const localVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const [remoteStreamVersion, setRemoteStreamVersion] = useState(0);
  const [screenStreamVersion, setScreenStreamVersion] = useState(0);
  const speakingRef = useRef(false);
  const autoSensRef = useRef(currentUser.settings?.autoSensitivity ?? true);
  const thresholdRef = useRef(normalizeThresholdDb(currentUser.settings?.sensitivityThreshold));
  const isMutedRef = useRef(isMuted);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gateGainRef = useRef<GainNode | null>(null);
  const noiseFloorRef = useRef<number | null>(null);
  const gateOpenRef = useRef(false);
  const gateHoldUntilRef = useRef(0);
  const lastMeterUpdateRef = useRef(0);
  const lastLogRef = useRef(0);
  const AUTO_THRESHOLD = 12;
  const DEBUG_AUDIO = (import.meta.env.VITE_AUDIO_DEBUG as string | undefined) === 'true';
  
  const t = translations[lang];

  const resumeAudioContext = useCallback(async () => {
    const ctx = audioContextRef.current;
    if (!ctx || ctx.state === 'running') return;
    try {
      await ctx.resume();
    } catch (err) {
      console.warn('[VoiceStage] audioContext resume failed', err);
    }
  }, []);

  const iceServers = useMemo(() => {
    const servers: RTCIceServer[] = [];
    const stunUrls = (import.meta.env.VITE_STUN_URLS as string | undefined)
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (stunUrls && stunUrls.length > 0) {
      servers.push({ urls: stunUrls });
    }
    const turnUrl = import.meta.env.VITE_TURN_URL as string | undefined;
    const turnUser = import.meta.env.VITE_TURN_USER as string | undefined;
    const turnPass = import.meta.env.VITE_TURN_PASS as string | undefined;
    if (turnUrl && turnUser && turnPass) {
      servers.push({ urls: turnUrl, username: turnUser, credential: turnPass });
    }
    return servers;
  }, []);

  const getParticipantState = useCallback((userId: string) => {
    return backend.getVoiceParticipantState?.(channel.id, userId) || null;
  }, [channel.id, voiceStateTick]);

  const attachRemoteMedia = useCallback((userId: string) => {
    const audioStream = remoteAudioStreamsRef.current.get(userId);
    if (audioStream) {
      const audioEl = remoteAudioRefs.current.get(userId);
      if (audioEl && audioEl.srcObject !== audioStream) {
        audioEl.srcObject = audioStream;
        audioEl.autoplay = true;
        audioEl.playsInline = true;
        audioEl.muted = false;
        audioEl.volume = (userVolumes[userId] ?? 100) / 100;
        audioEl.play().catch((err) => {
          console.warn('[VoiceStage] audio.play failed', err?.name || err);
          requestAnimationFrame(() => {
            audioEl.play().catch((retryErr) => {
              console.warn('[VoiceStage] audio.play retry failed', retryErr?.name || retryErr);
            });
          });
        });
      }
    }

    const videoStream = remoteVideoStreamsRef.current.get(userId);
    if (videoStream) {
      const videoEl = remoteVideoRefs.current.get(userId);
      if (videoEl && videoEl.srcObject !== videoStream) {
        videoEl.srcObject = videoStream;
        videoEl.play().catch(() => {});
      }
    }
  }, [userVolumes]);

  const getCurrentVideoTrack = useCallback(() => {
    return screenTrackRef.current ?? localVideoTrackRef.current ?? null;
  }, []);

  const applyLocalTracksToPeer = useCallback((state: PeerState) => {
    state.audioSender.replaceTrack(localAudioTrackRef.current ?? null);
    state.videoSender.replaceTrack(getCurrentVideoTrack());
  }, [getCurrentVideoTrack]);

  useEffect(() => {
    const refreshParticipants = () => {
      setParticipants(backend.getVoiceParticipants(channel.id));
      setVoiceStateTick((v) => v + 1);
    };

    const unsubMusic = backend.subscribe(`musicUpdated:${channel.id}`, (newState: MusicState) => {
      setMusicState(newState);
      if (newState.trackId) setIsMusicBusy(false);
    });

    const unsubGlobal = backend.subscribe('serversUpdated', refreshParticipants);
    refreshParticipants();

    return () => {
      unsubMusic();
      unsubGlobal();
    };
  }, [channel.id]);

  useEffect(() => {
    participants.forEach((p) => {
      if (p.id === currentUser.id) return;
      const state = getParticipantState(p.id);
      if (state?.screenSharing) {
        attachRemoteMedia(p.id);
        const videoEl = remoteVideoRefs.current.get(p.id);
        if (videoEl) {
          videoEl.play().catch(() => {
            requestAnimationFrame(() => {
              videoEl.play().catch(() => {});
            });
          });
        }
      }
    });
  }, [participants, currentUser.id, getParticipantState, attachRemoteMedia, voiceStateTick]);

  const withNegotiationLock = useCallback(async (state: PeerState, fn: () => Promise<void>) => {
    const previous = state.negotiationLock;
    let release: (() => void) | null = null;
    state.negotiationLock = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      await fn();
    } finally {
      if (release) release();
    }
  }, []);

  const getPeerState = useCallback((remoteUserId: string): PeerState | null => {
    const existing = peerStatesRef.current.get(remoteUserId);
    if (existing) return existing;
    const socket = backend.getSocket?.();
    if (!socket) return null;
    const pc = new RTCPeerConnection({ iceServers });
    const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const videoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
    const polite = currentUser.id > remoteUserId;
    const state: PeerState = {
      pc,
      polite,
      makingOffer: false,
      ignoreOffer: false,
      isSettingRemoteAnswerPending: false,
      negotiationLock: Promise.resolve(),
      audioSender: audioTransceiver.sender,
      videoSender: videoTransceiver.sender
    };
    peerStatesRef.current.set(remoteUserId, state);
    applyLocalTracksToPeer(state);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('webrtc:ice', {
          channelId: channel.id,
          toUserId: remoteUserId,
          fromUserId: currentUser.id,
          candidate: event.candidate
        });
      }
    };

    pc.ontrack = (event) => {
      const track = event.track;
      if (!track) return;

      const isAudio = track.kind === 'audio';
      const mapRef = isAudio ? remoteAudioStreamsRef : remoteVideoStreamsRef;
      let stream = mapRef.current.get(remoteUserId);
      if (!stream) {
        stream = new MediaStream();
        mapRef.current.set(remoteUserId, stream);
      } else {
        stream.getTracks().forEach((t) => {
          if (t.kind === track.kind) {
            stream?.removeTrack(t);
          }
        });
      }
      stream.addTrack(track);

      if (isAudio) {
        console.info('[VoiceStage] ontrack audio', remoteUserId);
      } else {
        console.info('[VoiceStage] ontrack video', remoteUserId);
      }

      track.onunmute = () => {
        console.info('[VoiceStage] track onunmute', remoteUserId, track.kind);
        attachRemoteMedia(remoteUserId);
        if (track.kind === 'video') {
          const videoEl = remoteVideoRefs.current.get(remoteUserId);
          if (videoEl) {
            videoEl.play().catch(() => {
              requestAnimationFrame(() => {
                videoEl.play().catch(() => {});
              });
            });
          }
        }
      };
      track.onmute = () => {
        console.info('[VoiceStage] track onmute', remoteUserId, track.kind);
      };

      attachRemoteMedia(remoteUserId);
      setRemoteStreamVersion((v) => v + 1);
    };

    pc.onnegotiationneeded = async () => {
      await withNegotiationLock(state, async () => {
        if (state.makingOffer) return;
        if (pc.signalingState !== 'stable') return;
        try {
          state.makingOffer = true;
          const offer = await pc.createOffer();
          if (pc.signalingState !== 'stable') return;
          await pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', {
            channelId: channel.id,
            toUserId: remoteUserId,
            fromUserId: currentUser.id,
            sdp: pc.localDescription
          });
          console.info('[VoiceStage] offer sent', remoteUserId);
        } finally {
          state.makingOffer = false;
        }
      });
    };

    return state;
  }, [applyLocalTracksToPeer, attachRemoteMedia, channel.id, currentUser.id, iceServers, withNegotiationLock]);

  const updatePeerTracks = useCallback(() => {
    peerStatesRef.current.forEach((state) => {
      applyLocalTracksToPeer(state);
    });
  }, [applyLocalTracksToPeer]);

  const restartIce = useCallback(async (remoteUserId: string) => {
    const state = getPeerState(remoteUserId);
    const socket = backend.getSocket?.();
    if (!state || !socket) return;
    await withNegotiationLock(state, async () => {
      if (state.makingOffer) return;
      if (state.pc.signalingState !== 'stable') return;
      try {
        state.makingOffer = true;
        const offer = await state.pc.createOffer({ iceRestart: true });
        if (state.pc.signalingState !== 'stable') return;
        await state.pc.setLocalDescription(offer);
        socket.emit('webrtc:offer', {
          channelId: channel.id,
          toUserId: remoteUserId,
          fromUserId: currentUser.id,
          sdp: state.pc.localDescription
        });
        console.info('[VoiceStage] iceRestart offer sent', remoteUserId);
      } finally {
        state.makingOffer = false;
      }
    });
  }, [applyLocalTracksToPeer, channel.id, currentUser.id, getPeerState, withNegotiationLock]);

  const removePeer = useCallback((userId: string) => {
    const state = peerStatesRef.current.get(userId);
    if (state) {
      state.pc.close();
    }
    peerStatesRef.current.delete(userId);
    remoteAudioStreamsRef.current.delete(userId);
    remoteVideoStreamsRef.current.delete(userId);
    iceQueueRef.current.delete(userId);
    const audioEl = remoteAudioRefs.current.get(userId);
    if (audioEl) {
      audioEl.srcObject = null;
      audioEl.remove();
    }
    remoteAudioRefs.current.delete(userId);
    const videoEl = remoteVideoRefs.current.get(userId);
    if (videoEl) {
      videoEl.srcObject = null;
    }
    remoteVideoRefs.current.delete(userId);
    setRemoteStreamVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    const socket = backend.getSocket?.();
    if (!socket) return;

    const handleOffer = async (payload: any) => {
      if (payload.channelId !== channel.id || payload.fromUserId === currentUser.id) return;
      const state = getPeerState(payload.fromUserId);
      if (!state) return;
      const pc = state.pc;
      const description = new RTCSessionDescription(payload.sdp);
      const offerCollision = state.makingOffer || pc.signalingState !== 'stable';
      state.ignoreOffer = !state.polite && offerCollision;
      if (state.ignoreOffer) return;
      await withNegotiationLock(state, async () => {
        applyLocalTracksToPeer(state);
        state.isSettingRemoteAnswerPending = description.type === 'offer';
        await pc.setRemoteDescription(description);
        state.isSettingRemoteAnswerPending = false;
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', {
          channelId: channel.id,
          toUserId: payload.fromUserId,
          fromUserId: currentUser.id,
          sdp: pc.localDescription
        });
        console.info('[VoiceStage] answer sent', payload.fromUserId);
      });
      const queued = iceQueueRef.current.get(payload.fromUserId);
      if (queued && queued.length > 0) {
        for (const candidate of queued) {
          await pc.addIceCandidate(candidate);
        }
        iceQueueRef.current.delete(payload.fromUserId);
      }
    };

    const handleAnswer = async (payload: any) => {
      if (payload.channelId !== channel.id || payload.toUserId !== currentUser.id) return;
      const state = getPeerState(payload.fromUserId);
      if (!state) return;
      const pc = state.pc;
      await withNegotiationLock(state, async () => {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        console.info('[VoiceStage] answer applied', payload.fromUserId);
      });
      const queued = iceQueueRef.current.get(payload.fromUserId);
      if (queued && queued.length > 0) {
        for (const candidate of queued) {
          await pc.addIceCandidate(candidate);
        }
        iceQueueRef.current.delete(payload.fromUserId);
      }
    };

    const handleIce = async (payload: any) => {
      if (payload.channelId !== channel.id || payload.toUserId !== currentUser.id) return;
      const state = getPeerState(payload.fromUserId);
      if (!state) return;
      const pc = state.pc;
      if (pc.remoteDescription) {
        await pc.addIceCandidate(payload.candidate);
      } else {
        const queue = iceQueueRef.current.get(payload.fromUserId) || [];
        queue.push(payload.candidate);
        iceQueueRef.current.set(payload.fromUserId, queue);
      }
    };

    const unsubOffer = backend.subscribe('webrtc:offer', handleOffer);
    const unsubAnswer = backend.subscribe('webrtc:answer', handleAnswer);
    const unsubIce = backend.subscribe('webrtc:ice', handleIce);

    return () => {
      unsubOffer();
      unsubAnswer();
      unsubIce();
    };
  }, [applyLocalTracksToPeer, channel.id, currentUser.id, getPeerState, withNegotiationLock]);

  useEffect(() => {
    const socket = backend.getSocket?.();
    if (!socket) return;

    const remoteUsers = participants.filter((p) => p.id !== currentUser.id);
    const remoteIds = new Set(remoteUsers.map((p) => p.id));

    for (const existingId of peerStatesRef.current.keys()) {
      if (!remoteIds.has(existingId)) {
        removePeer(existingId);
      }
    }

    const ensurePeer = async (userId: string) => {
      if (peerStatesRef.current.has(userId)) return;
      const state = getPeerState(userId);
      if (!state) return;
      applyLocalTracksToPeer(state);
      if (currentUser.id > userId) return;
      if (state.pc.signalingState !== 'stable') return;
      await withNegotiationLock(state, async () => {
        try {
          state.makingOffer = true;
          const offer = await state.pc.createOffer();
          await state.pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', {
            channelId: channel.id,
            toUserId: userId,
            fromUserId: currentUser.id,
            sdp: state.pc.localDescription
          });
          console.info('[VoiceStage] initial offer sent', userId);
        } finally {
          state.makingOffer = false;
        }
      });
    };

    remoteUsers.forEach((user) => {
      ensurePeer(user.id);
    });
  }, [applyLocalTracksToPeer, channel.id, currentUser.id, participants, getPeerState, removePeer, updatePeerTracks, withNegotiationLock]);

  useEffect(() => {
    if (!musicAudioRef.current) {
      musicAudioRef.current = new Audio();
    }
    const audio = musicAudioRef.current;

    const findTrack = (id: string | null) => {
      if (!id) return null;
      const mt = MOCK_TRACKS.find(tr => tr.id === id);
      if (mt) return mt;
      if (id.startsWith('http')) {
        return { id, title: 'External Stream', artist: 'Orbit Bot', url: id, duration: 1800 }; 
      }
      return null;
    };

    if (musicState.trackId && musicState.isPlaying) {
      const track = findTrack(musicState.trackId);
      if (track) {
        if (audio.src !== track.url) {
          audio.src = track.url;
        }
        
        const elapsedSinceStart = (Date.now() - musicState.startTime) / 1000;
        const targetTime = (musicState.pausedAt || 0) + (musicState.pausedAt === undefined ? elapsedSinceStart : 0);
        const syncedTime = targetTime % track.duration;
        
        if (Math.abs(audio.currentTime - syncedTime) > 2) {
          audio.currentTime = syncedTime;
        }
        
        audio.play().catch(e => {
            console.warn("Autoplay blocked or audio error", e);
        });
      }
    } else {
      audio.pause();
    }

    return () => audio.pause();
  }, [musicState]);

  useEffect(() => {
    if (musicAudioRef.current) {
      musicAudioRef.current.volume = localMusicVolume / 100;
    }
  }, [localMusicVolume]);

  const handleStartMusic = (trackId: string) => {
    backend.updateVoiceMusic(channel.id, {
      trackId,
      isPlaying: true,
      startTime: Date.now(),
      pausedAt: undefined
    });
    setShowMusicMenu(false);
  };

  const handleStartMusicByLink = () => {
    if (!musicLinkInput.trim()) return;
    let url = musicLinkInput.trim();
    setIsMusicBusy(true);
    
    if (url.includes('youtube.com') || url.includes('youtu.be') || url.includes('soundcloud.com')) {
      const demoUrl = MOCK_TRACKS[Math.floor(Math.random() * MOCK_TRACKS.length)].url;
      backend.updateVoiceMusic(channel.id, {
        trackId: demoUrl, 
        isPlaying: true,
        startTime: Date.now(),
        pausedAt: undefined
      });
    } else if (url.startsWith('http')) {
      backend.updateVoiceMusic(channel.id, {
        trackId: url,
        isPlaying: true,
        startTime: Date.now(),
        pausedAt: undefined
      });
    } else {
      alert(t.invalidLink);
      setIsMusicBusy(false);
      return;
    }
    
    setMusicLinkInput('');
    setShowMusicMenu(false);
  };

  const handleTogglePlay = () => {
    if (!musicState.trackId) return;
    backend.updateVoiceMusic(channel.id, {
      isPlaying: !musicState.isPlaying,
      pausedAt: !musicState.isPlaying ? undefined : musicAudioRef.current?.currentTime,
      startTime: !musicState.isPlaying ? Date.now() - (musicState.pausedAt || 0) * 1000 : musicState.startTime
    });
  };

  const handleStopMusic = () => {
    backend.updateVoiceMusic(channel.id, { trackId: null, isPlaying: false });
  };

  const activeTrackName = useMemo(() => {
    if (!musicState.trackId) return t.selectTrack;
    const mt = MOCK_TRACKS.find(t => t.id === musicState.trackId);
    if (mt) return mt.title;
    if (musicState.trackId.includes('http')) return 'Streaming Link';
    return t.selectTrack;
  }, [musicState.trackId, t]);

  useEffect(() => {
    autoSensRef.current = currentUser.settings?.autoSensitivity ?? true;
    thresholdRef.current = normalizeThresholdDb(currentUser.settings?.sensitivityThreshold);
  }, [currentUser.settings?.autoSensitivity, currentUser.settings?.sensitivityThreshold]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const stopMic = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
    }
    micStreamRef.current = null;
    localStreamRef.current = null;
    localAudioTrackRef.current = null;
    analyserRef.current = null;
    gateGainRef.current = null;
    noiseFloorRef.current = null;
    gateOpenRef.current = false;
    gateHoldUntilRef.current = 0;
    speakingRef.current = false;
    setIsSpeaking(false);
  }, []);

  const startMic = useCallback(async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
      const noiseSuppressionEnabled = currentUser.settings?.noiseSuppression ?? true;
      const autoGainControlEnabled = (currentUser.settings as any)?.autoGainControl ?? false;
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: noiseSuppressionEnabled,
          autoGainControl: autoGainControlEnabled
        },
        video: false
      });
      micStreamRef.current = micStream;
      localStreamRef.current = micStream;

      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const audioContext = new AudioContextClass();
      audioContextRef.current = audioContext;
      await audioContext.resume().catch(() => {});

      const source = audioContext.createMediaStreamSource(micStream);
      const highpass = audioContext.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 80;

      const gateGain = audioContext.createGain();
      gateGain.gain.value = 0.001;
      gateGainRef.current = gateGain;

      const compressor = audioContext.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.ratio.value = 2;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.3;

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      analyserRef.current = analyser;

      const destination = audioContext.createMediaStreamDestination();

      source.connect(highpass);
      highpass.connect(analyser);
      highpass.connect(gateGain);
      gateGain.connect(compressor);
      compressor.connect(destination);

      const processedTrack = destination.stream.getAudioTracks()[0] || null;
      localAudioTrackRef.current = processedTrack;
      if (processedTrack) {
        processedTrack.enabled = !isMutedRef.current;
      }

      if (DEBUG_AUDIO) {
        console.info('[mic] settings', micStream.getAudioTracks()[0]?.getSettings?.());
      }
      updatePeerTracks();

      const floatData = typeof analyser.getFloatTimeDomainData === 'function';
      const floatBuffer = floatData ? new Float32Array(analyser.fftSize) : null;
      const byteBuffer = floatData ? null : new Uint8Array(analyser.fftSize);

      const checkVolume = () => {
        const now = performance.now();
        if (now - lastMeterUpdateRef.current < 40) {
          rafRef.current = requestAnimationFrame(checkVolume);
          return;
        }
        lastMeterUpdateRef.current = now;

        let rms = 0;
        if (floatData && floatBuffer) {
          analyser.getFloatTimeDomainData(floatBuffer);
          let sum = 0;
          for (let i = 0; i < floatBuffer.length; i++) {
            const v = floatBuffer[i];
            sum += v * v;
          }
          rms = Math.sqrt(sum / floatBuffer.length);
        } else if (byteBuffer) {
          analyser.getByteTimeDomainData(byteBuffer);
          let sum = 0;
          for (let i = 0; i < byteBuffer.length; i++) {
            const v = (byteBuffer[i] - 128) / 128;
            sum += v * v;
          }
          rms = Math.sqrt(sum / byteBuffer.length);
        }

        const levelDb = rms > 0 ? 20 * Math.log10(rms) : -90;
        const clampedDb = Math.max(-90, Math.min(0, levelDb));

        if (!gateOpenRef.current) {
          if (noiseFloorRef.current === null) noiseFloorRef.current = clampedDb;
          const alpha = 0.05;
          noiseFloorRef.current = noiseFloorRef.current * (1 - alpha) + clampedDb * alpha;
        }

        let thresholdDb = thresholdRef.current;
        if (autoSensRef.current) {
          const noiseFloorDb = noiseFloorRef.current ?? -60;
          thresholdDb = Math.max(-55, Math.min(-30, noiseFloorDb + AUTO_THRESHOLD));
        }

        const openThreshold = thresholdDb;
        const closeThreshold = thresholdDb - 6;
        const attackTime = 0.02;
        const releaseTime = 0.3;
        const closedGain = 0.001;
        if (clampedDb > openThreshold) {
          gateHoldUntilRef.current = now + 150;
          if (!gateOpenRef.current) {
            gateOpenRef.current = true;
            gateGain.gain.setTargetAtTime(1, audioContext.currentTime, attackTime);
          }
        } else if (clampedDb < closeThreshold && now > gateHoldUntilRef.current) {
          if (gateOpenRef.current) {
            gateOpenRef.current = false;
            gateGain.gain.setTargetAtTime(closedGain, audioContext.currentTime, releaseTime);
          }
        }

        const speaking = !isMutedRef.current && clampedDb > thresholdDb;
        if (speakingRef.current !== speaking) {
          speakingRef.current = speaking;
          setIsSpeaking(speaking);
        }

        if (DEBUG_AUDIO && now - lastLogRef.current > 5000) {
          lastLogRef.current = now;
          console.info('[mic] threshold/noise', { thresholdDb, noiseFloorDb: noiseFloorRef.current, gateOpen: gateOpenRef.current });
        }

        rafRef.current = requestAnimationFrame(checkVolume);
      };

      checkVolume();
    } catch (err) {
      console.error("Media Error:", err);
      setIsSpeaking(false);
    }
  }, [currentUser.settings?.noiseSuppression, updatePeerTracks]);

  useEffect(() => {
    stopMic();
    startMic();
    return () => stopMic();
  }, [currentUser.settings?.noiseSuppression, startMic, stopMic]);

  useEffect(() => {
    if (localAudioTrackRef.current) {
      localAudioTrackRef.current.enabled = !isMuted;
    }
  }, [isMuted]);

  useEffect(() => {
    let videoTrack: MediaStreamTrack | null = null;
    let cameraStream: MediaStream | null = null;

    const startVideo = async () => {
      if (!videoOn) {
        if (videoRef.current) videoRef.current.srcObject = null;
        if (localVideoTrackRef.current) localVideoTrackRef.current.stop();
        localVideoTrackRef.current = null;
        updatePeerTracks();
        return;
      }
      try {
        cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        videoTrack = cameraStream.getVideoTracks()[0] || null;
        localVideoTrackRef.current = videoTrack;
        if (videoTrack && videoRef.current) {
          const previewStream = new MediaStream([videoTrack]);
          videoRef.current.srcObject = previewStream;
          videoRef.current.play().catch(() => {});
        }
        updatePeerTracks();
      } catch (err) {
        console.error("Media Error:", err);
        setVideoOn(false);
      }
    };

    startVideo();

    return () => {
      if (cameraStream) cameraStream.getTracks().forEach((t) => t.stop());
    };
  }, [videoOn, updatePeerTracks]);

  useEffect(() => {
    const startScreenShare = async () => {
      if (isScreenSharing) {
        try {
          if (!navigator.mediaDevices.getDisplayMedia) {
             throw new Error("Display capture not supported in this browser.");
          }
          const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
          screenStreamRef.current = screenStream;
          const track = screenStream.getVideoTracks()[0] || null;
          if (track) track.contentHint = 'detail';
          screenTrackRef.current = track;
          updatePeerTracks();
          setScreenStreamVersion((v) => v + 1);
          screenStream.getVideoTracks()[0].onended = () => {
            if (backend.updateVoiceState) {
              backend.updateVoiceState(channel.id, currentUser.id, { screenSharing: false });
            }
            setIsScreenSharing(false);
            setIsFullscreen(false);
          };
        } catch (err: any) {
          if (err.name === 'NotAllowedError' || err.name === 'AbortError') {
             console.info("Screen share cancelled by user.");
          } else {
             console.error("Screen Share Error:", err);
             alert(err.message || t.screenShareDenied);
          }
          setIsScreenSharing(false);
        }
      } else {
        if (screenStreamRef.current) {
          screenStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        screenStreamRef.current = null;
        screenTrackRef.current = null;
        setScreenStreamVersion((v) => v + 1);
        updatePeerTracks();
      }
    };
    startScreenShare();
  }, [isScreenSharing, updatePeerTracks, t.screenShareDenied]);

  const toggleScreenShare = () => setIsScreenSharing(!isScreenSharing);

  const toggleFullscreen = () => {
    if (!screenContainerRef.current) return;
    if (!document.fullscreenElement) {
      screenContainerRef.current.requestFullscreen().catch(e => console.error(e));
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  const handleVolumeChange = (userId: string, val: number) => {
      setUserVolumes(prev => ({ ...prev, [userId]: val }));
  };

  const attachScreenStream = useCallback((el: HTMLVideoElement | null, stream: MediaStream | null) => {
    if (!el || !stream) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.play().catch(() => {
      requestAnimationFrame(() => {
        el.play().catch(() => {});
      });
    });
  }, []);

  useEffect(() => {
    remoteAudioRefs.current.forEach((el, userId) => {
      el.volume = (userVolumes[userId] ?? 100) / 100;
    });
  }, [userVolumes]);

  useEffect(() => {
    if (backend.updateVoiceState) {
      backend.updateVoiceState(channel.id, currentUser.id, {
        muted: isMuted,
        videoOn,
        screenSharing: isScreenSharing
      });
    }
  }, [channel.id, currentUser.id, isMuted, videoOn, isScreenSharing]);

  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    const unlock = () => {
      if (audioUnlockRef.current) return;
      audioUnlockRef.current = true;
      resumeAudioContext();
      remoteAudioRefs.current.forEach((el) => {
        el.play().catch((err) => {
          console.warn('[VoiceStage] audio.play failed after unlock', err?.name || err);
        });
      });
    };
    const onPointer = () => unlock();
    const onKey = () => unlock();
    window.addEventListener('pointerdown', onPointer, { once: true });
    window.addEventListener('keydown', onKey, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [resumeAudioContext]);

  useEffect(() => {
    return () => {
      peerStatesRef.current.forEach((state) => state.pc.close());
      peerStatesRef.current.clear();
      remoteAudioStreamsRef.current.clear();
      remoteVideoStreamsRef.current.clear();
      iceQueueRef.current.clear();
      remoteAudioRefs.current.forEach((el) => {
        el.srcObject = null;
        el.remove();
      });
      remoteAudioRefs.current.clear();
      remoteVideoRefs.current.forEach((el) => {
        el.srcObject = null;
      });
      remoteVideoRefs.current.clear();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      localStreamRef.current = null;
      localAudioTrackRef.current = null;
      localVideoTrackRef.current = null;
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      screenStreamRef.current = null;
      screenTrackRef.current = null;
    };
  }, [channel.id]);

  const remoteSharers = useMemo(() => {
    return participants.filter((p) => {
      if (p.id === currentUser.id) return false;
      return !!getParticipantState(p.id)?.screenSharing;
    });
  }, [participants, currentUser.id, channel.id, voiceStateTick, remoteStreamVersion, getParticipantState]);

  const localSharerEnabled = isScreenSharing === true;

  const allSharers = useMemo(() => {
    const list: Array<{ id: string; user: User; isLocal: boolean }> = [];
    if (localSharerEnabled) {
      list.push({ id: currentUser.id, user: currentUser, isLocal: true });
    }
    remoteSharers.forEach((user) => {
      list.push({ id: user.id, user, isLocal: false });
    });
    return list;
  }, [localSharerEnabled, currentUser, remoteSharers]);

  useEffect(() => {
    if (!selectedSharerId) return;
    if (!allSharers.some((sharer) => sharer.id === selectedSharerId)) {
      setSelectedSharerId(null);
      setViewMode('AUTO');
    }
  }, [allSharers, selectedSharerId]);

  const totalScreenSharers = allSharers.length;
  const isShowingScreenShare = viewMode !== 'OFF' && totalScreenSharers > 0;

  const activeSharerId = useMemo(() => {
    if (viewMode === 'OFF' || viewMode === 'GRID') return null;
    if (selectedSharerId) return selectedSharerId;
    if (remoteSharers.length > 0) return remoteSharers[0].id;
    if (localSharerEnabled) return currentUser.id;
    return null;
  }, [viewMode, selectedSharerId, remoteSharers, localSharerEnabled, currentUser.id]);

  const activeSharer = useMemo(() => {
    if (!activeSharerId) return null;
    return allSharers.find((sharer) => sharer.id === activeSharerId) || null;
  }, [allSharers, activeSharerId]);

  const screenTiles = useMemo(() => {
    if (viewMode === 'OFF') return [];
    return allSharers.map((sharer) => ({
      id: sharer.id,
      label: sharer.isLocal ? (lang === 'ru' ? 'Вы' : 'You') : (sharer.user.settings?.nickname || sharer.user.username),
      stream: sharer.isLocal ? screenStreamRef.current : (remoteVideoStreamsRef.current.get(sharer.id) || null),
      isLocal: sharer.isLocal
    }));
  }, [viewMode, allSharers, remoteStreamVersion, screenStreamVersion, currentUser.id, currentUser.username, currentUser.settings?.nickname, lang]);

  useEffect(() => {
    if (!screenRef.current) return;
    if (viewMode === 'GRID' || viewMode === 'OFF') {
      screenRef.current.srcObject = null;
      return;
    }
    if (!activeSharerId) {
      screenRef.current.srcObject = null;
      return;
    }
    const stream = activeSharerId === currentUser.id
      ? screenStreamRef.current
      : (remoteVideoStreamsRef.current.get(activeSharerId) || null);
    if (!stream) {
      screenRef.current.srcObject = null;
      return;
    }
    if (screenRef.current.srcObject !== stream) {
      screenRef.current.srcObject = stream;
    }
    screenRef.current.play().catch(() => {
      requestAnimationFrame(() => {
        screenRef.current?.play().catch(() => {});
      });
    });
  }, [viewMode, activeSharerId, remoteStreamVersion, screenStreamVersion, currentUser.id, isScreenSharing]);

  useEffect(() => {
    if (viewMode === 'GRID' || viewMode === 'OFF') return;
    if (!activeSharerId || activeSharerId === currentUser.id) return;
    const timer = setTimeout(() => {
      const videoEl = screenRef.current;
      if (!videoEl) return;
      if (videoEl.videoWidth === 0) {
        console.info('[VoiceStage] screen watchdog: retry ice', activeSharerId);
        restartIce(activeSharerId);
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [viewMode, activeSharerId, currentUser.id, restartIce, remoteStreamVersion]);

  const isCollapsed = !!collapsed;
  const sharerIndex = useMemo(() => {
    if (allSharers.length === 0) return 0;
    const currentId = selectedSharerId ?? activeSharerId ?? allSharers[0].id;
    const idx = allSharers.findIndex((sharer) => sharer.id === currentId);
    return idx >= 0 ? idx : 0;
  }, [allSharers, selectedSharerId, activeSharerId]);

  const cycleSharer = useCallback((direction: number) => {
    if (allSharers.length === 0) return;
    const currentId = selectedSharerId ?? activeSharerId ?? allSharers[0].id;
    const idx = allSharers.findIndex((sharer) => sharer.id === currentId);
    const base = idx >= 0 ? idx : 0;
    const nextIdx = (base + direction + allSharers.length) % allSharers.length;
    setSelectedSharerId(allSharers[nextIdx].id);
    setViewMode('SINGLE');
  }, [allSharers, selectedSharerId, activeSharerId]);

  return (
    <div className={isCollapsed ? "w-80 bg-orbit-900/95 border border-orbit-700 rounded-2xl shadow-2xl" : "flex-1 bg-black flex flex-col relative overflow-hidden h-full"}>
      {isCollapsed ? (
        <div className="p-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-black text-green-500 uppercase tracking-widest">
              {lang === 'ru' ? 'ГОЛОС' : 'VOICE'}
            </div>
            <div className="text-sm font-bold text-white truncate">{channel.name}</div>
            <div className="text-[10px] text-gray-400">
              {participants.length} {lang === 'ru' ? 'участ.' : 'members'}
            </div>
          </div>
          <div className="flex items-center space-x-1">
            <button
              onClick={onToggleMute}
              className={`p-2 rounded-lg transition-all ${!isMuted ? 'bg-orbit-700 text-white hover:bg-orbit-600' : 'bg-white text-black hover:bg-gray-200'}`}
              title={t.micTooltip}
            >
              {!isMuted ? <Icons.Mic /> : <Icons.MicOff />}
            </button>
            <button
              onClick={() => setVideoOn(!videoOn)}
              className={`p-2 rounded-lg transition-all ${videoOn ? 'bg-white text-black' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
              title={lang === 'ru' ? 'Камера' : 'Camera'}
            >
              {videoOn ? <Icons.Video /> : <Icons.VideoOff />}
            </button>
            <button
              onClick={toggleScreenShare}
              className={`p-2 rounded-lg transition-all ${isScreenSharing ? 'bg-green-500 text-white' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
              title={lang === 'ru' ? 'Демонстрация экрана' : 'Screen Share'}
            >
              <Icons.ScreenShare />
            </button>
            <button onClick={onLeave} className="p-2 rounded-lg bg-red-600/20 text-red-500 hover:bg-red-600 hover:text-white transition-all">
              <Icons.X />
            </button>
          </div>
        </div>
      ) : (
        <>
        <div className="flex-1 p-4 flex flex-col items-center justify-center gap-4 overflow-y-auto">
        
        {/* Shared Music Panel */}
        <div className="w-full max-w-sm glass-panel rounded-2xl p-4 border border-white/10 animate-in fade-in zoom-in-95 duration-500 z-30 shadow-2xl">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center space-x-3">
              <div className={`w-10 h-10 rounded-xl bg-orbit-accent flex items-center justify-center text-white shadow-lg ${musicState.isPlaying ? 'animate-pulse' : ''}`}>
                {isMusicBusy ? (
                   <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                   musicState.isPlaying ? '🎵' : '🎶'
                )}
              </div>
              <div>
                <h4 className="text-xs font-black text-gray-500 uppercase tracking-widest">{t.musicPlayer}</h4>
                <p className="text-sm font-bold text-white truncate max-w-[150px]">
                  {isMusicBusy ? t.musicLoading : activeTrackName}
                </p>
              </div>
            </div>
            <div className="flex space-x-1">
              <button 
                onClick={() => setShowMusicMenu(!showMusicMenu)} 
                className={`p-2 rounded-lg transition-all ${showMusicMenu ? 'bg-orbit-accent text-white' : 'bg-orbit-900 text-gray-400 hover:text-white'}`}
              >
                <Icons.Plus />
              </button>
              {musicState.trackId && (
                <button onClick={handleStopMusic} className="p-2 rounded-lg bg-red-500/20 text-red-500 hover:bg-red-500 hover:text-white transition-all">
                  <Icons.X />
                </button>
              )}
            </div>
          </div>

          {showMusicMenu ? (
            <div className="space-y-3 animate-in slide-in-from-top-2">
              <div className="relative group">
                <input 
                  type="text" 
                  value={musicLinkInput}
                  onChange={(e) => setMusicLinkInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleStartMusicByLink()}
                  placeholder={t.pasteLink}
                  className="w-full bg-orbit-900 border border-white/5 rounded-xl p-3 text-xs text-white outline-none focus:border-orbit-accent transition-all pr-10"
                />
                <button 
                  onClick={handleStartMusicByLink}
                  disabled={isMusicBusy}
                  className="absolute right-2 top-1.5 p-1.5 rounded-lg bg-orbit-accent text-white hover:bg-orbit-accentHover transition-colors shadow-lg disabled:opacity-50"
                >
                  <Icons.Send />
                </button>
              </div>
              
              <div className="h-[1px] bg-white/5" />

              <div className="space-y-2 max-h-40 overflow-y-auto custom-scrollbar pr-2">
                {MOCK_TRACKS.map(track => (
                  <button 
                    key={track.id} 
                    onClick={() => handleStartMusic(track.id)}
                    className={`w-full flex items-center justify-between p-2 rounded-lg border transition-all ${musicState.trackId === track.id ? 'bg-orbit-accent/20 border-orbit-accent' : 'bg-orbit-800/50 border-white/5 hover:border-white/10'}`}
                  >
                    <div className="text-left">
                      <div className="text-xs font-bold text-white">{track.title}</div>
                      <div className="text-[10px] text-gray-500">{track.artist}</div>
                    </div>
                    <span className="text-[10px] font-mono text-gray-500">
                      {Math.floor(track.duration / 60)}:{(track.duration % 60).toString().padStart(2, '0')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : musicState.trackId ? (
            <div className="space-y-4 animate-in fade-in">
              <div className="flex items-center space-x-4">
                 <button onClick={handleTogglePlay} className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-all shadow-xl">
                    {musicState.isPlaying ? '⏸' : '▶'}
                 </button>
                 <div className="flex-1 space-y-1">
                    <div className="flex justify-between text-[10px] font-black text-gray-500 uppercase tracking-widest">
                       <span>{t.musicVolume}</span>
                       <span className="text-orbit-accent">{localMusicVolume}%</span>
                    </div>
                    <input 
                      type="range" 
                      min="0" max="100" 
                      value={localMusicVolume} 
                      onChange={(e) => setLocalMusicVolume(parseInt(e.target.value))}
                      className="w-full h-1.5 bg-orbit-900 rounded-lg appearance-none cursor-pointer accent-orbit-accent"
                    />
                 </div>
              </div>
              <div className="h-1 bg-orbit-900 rounded-full overflow-hidden relative">
                 <div className={`h-full bg-orbit-accent transition-all duration-1000 ${musicState.isPlaying ? 'shadow-[0_0_10px_rgba(99,102,241,0.5)]' : ''}`} style={{ width: musicState.isPlaying ? '60%' : '0%' }} />
              </div>
            </div>
          ) : (
            <div className="text-center py-4 text-xs text-gray-600 italic">
               {lang === 'ru' ? 'Выберите трек или вставьте ссылку' : 'Pick a track or paste a link'}
            </div>
          )}
        </div>

        {viewMode === 'OFF' && totalScreenSharers > 0 && (
          <div className="w-full max-w-lg bg-orbit-900/80 border border-orbit-700 rounded-2xl p-4 text-center text-sm text-gray-300 shadow-xl">
            <div className="font-bold">{totalScreenSharers} {lang === 'ru' ? 'пользователей демонстрируют экран' : 'users are sharing screens'}</div>
            <button onClick={() => setViewMode('AUTO')} className="mt-3 px-4 py-2 rounded-xl bg-orbit-accent text-white text-xs font-black uppercase tracking-widest shadow-lg">
              {lang === 'ru' ? 'Смотреть' : 'Watch'}
            </button>
          </div>
        )}

        {/* Large Screen Share View */}
        {isShowingScreenShare && (
          <div 
            ref={screenContainerRef}
            className={`w-full max-w-5xl ${isFullscreen ? 'h-full max-w-full' : 'aspect-video'} bg-orbit-900 rounded-2xl border-2 border-orbit-accent shadow-2xl relative overflow-hidden flex items-center justify-center animate-in zoom-in-95 duration-300 group`}
          >
            {viewMode === 'GRID' ? (
              <div className="w-full h-full grid grid-cols-1 sm:grid-cols-2 gap-2 p-2">
                {screenTiles.slice(0, 4).map((tile) => (
                  <div key={tile.id} className="relative bg-black rounded-xl overflow-hidden border border-white/5">
                    <video
                      autoPlay
                      playsInline
                      className="w-full h-full object-contain"
                      ref={(el) => attachScreenStream(el, tile.stream)}
                    />
                    <div className="absolute top-2 left-2 bg-black/60 text-white text-[10px] font-bold px-2 py-1 rounded">
                      {tile.label}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <video ref={screenRef} autoPlay playsInline className="w-full h-full object-contain" />
            )}
            <div className="absolute top-4 left-4 bg-orbit-accent px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest text-white shadow-lg flex items-center opacity-100 group-hover:opacity-100 transition-opacity">
               <span className="mr-2 animate-pulse"><Icons.ScreenShare /></span>
               {isScreenSharing ? (lang === 'ru' ? 'Вы демонстрируете экран' : 'You are sharing your screen') : (lang === 'ru' ? 'Демонстрация экрана' : 'Screen share')}
            </div>
            {viewMode !== 'GRID' && activeSharer && activeSharer.id !== currentUser.id && (
              <div className="absolute top-14 left-4 bg-black/60 px-3 py-1 rounded-full text-[10px] font-bold text-white shadow-lg">
                {activeSharer.user.settings?.nickname || activeSharer.user.username}
              </div>
            )}
            <div className="absolute top-4 right-4 flex items-center space-x-2 opacity-0 group-hover:opacity-100 transition-opacity">
               {allSharers.length > 1 && viewMode !== 'GRID' && (
                 <>
                   <button
                     onClick={() => cycleSharer(-1)}
                     className="bg-black/60 hover:bg-orbit-accent text-white p-2 rounded-lg backdrop-blur-md transition-all"
                     title={lang === 'ru' ? 'Предыдущий' : 'Previous'}
                   >
                     <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
                   </button>
                   <button
                     onClick={() => cycleSharer(1)}
                     className="bg-black/60 hover:bg-orbit-accent text-white p-2 rounded-lg backdrop-blur-md transition-all"
                     title={lang === 'ru' ? 'Следующий' : 'Next'}
                   >
                     <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
                   </button>
                   <div className="bg-black/60 text-white text-[10px] font-bold px-2 py-1 rounded">
                     {(sharerIndex + 1)} / {allSharers.length}
                   </div>
                 </>
               )}
               {allSharers.length > 1 && viewMode !== 'GRID' && (
                 <div className="flex items-center space-x-1">
                   {allSharers.map((sharer) => (
                     <button
                       key={sharer.id}
                       onClick={() => {
                         setSelectedSharerId(sharer.id);
                         setViewMode('SINGLE');
                       }}
                       className={`w-8 h-8 rounded-full overflow-hidden border ${(selectedSharerId ?? activeSharerId) === sharer.id ? 'border-orbit-accent' : 'border-white/10'} bg-orbit-800`}
                       title={sharer.isLocal ? (lang === 'ru' ? 'Вы' : 'You') : (sharer.user.settings?.nickname || sharer.user.username)}
                     >
                       <img src={sharer.user.avatarUrl} className="w-full h-full object-cover" />
                     </button>
                   ))}
                 </div>
               )}
               {allSharers.length >= 2 && (
                 <button
                   onClick={() => setViewMode(viewMode === 'GRID' ? 'AUTO' : 'GRID')}
                   className="bg-black/60 hover:bg-orbit-accent text-white px-3 py-2 rounded-lg backdrop-blur-md text-[10px] font-black uppercase tracking-widest transition-all"
                   title={lang === 'ru' ? 'Сетка' : 'Grid'}
                 >
                   {viewMode === 'GRID' ? (lang === 'ru' ? 'ОБЫЧ' : 'SINGLE') : 'GRID'}
                 </button>
               )}
               <button
                 onClick={() => setViewMode(viewMode === 'OFF' ? 'AUTO' : 'OFF')}
                 className="bg-black/60 hover:bg-orbit-accent text-white px-3 py-2 rounded-lg backdrop-blur-md text-[10px] font-black uppercase tracking-widest transition-all"
                 title={lang === 'ru' ? 'Не смотреть' : 'Hide'}
               >
                 {viewMode === 'OFF' ? (lang === 'ru' ? 'СМОТРЕТЬ' : 'WATCH') : (lang === 'ru' ? 'НЕ СМОТРЕТЬ' : 'HIDE')}
               </button>
               <button onClick={toggleFullscreen} className="bg-black/60 hover:bg-orbit-accent text-white p-2 rounded-lg backdrop-blur-md transition-all">
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path></svg>
               </button>
            </div>
          </div>
        )}

        {/* Participants Grid */}
        <div className="flex items-center justify-center flex-wrap gap-4">
          {participants.map(p => {
              const state = getParticipantState(p.id);
              const mutedFlag = p.id === currentUser.id ? isMuted : !!state?.muted;
              const hasRemoteVideo = p.id !== currentUser.id && !!remoteVideoStreamsRef.current.get(p.id) && !!(state?.videoOn || state?.screenSharing);
              return (
              <div key={p.id} className={`${isShowingScreenShare ? 'w-[200px] h-[130px]' : 'w-[300px] h-[200px]'} bg-orbit-800 rounded-lg border border-orbit-700 relative overflow-hidden flex items-center justify-center shadow-2xl transition-all duration-500 group`}>
                  {p.id === currentUser.id && videoOn ? (
                      <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover transform scale-x-[-1]" />
                  ) : hasRemoteVideo ? (
                      <video ref={(el) => {
                        if (el) {
                          remoteVideoRefs.current.set(p.id, el);
                          const stream = remoteVideoStreamsRef.current.get(p.id);
                          if (stream && el.srcObject !== stream) el.srcObject = stream;
                          el.play().catch(() => {});
                        } else {
                          remoteVideoRefs.current.delete(p.id);
                        }
                      }} autoPlay playsInline className="w-full h-full object-cover" />
                  ) : (
                      <div className="relative">
                        <img src={p.avatarUrl} className={`${isShowingScreenShare ? 'w-12 h-12' : 'w-20 h-20'} rounded-full border-2 border-orbit-700 shadow-xl transition-all`} />
                        {p.id === currentUser.id && isScreenSharing && (
                           <div className="absolute -bottom-1 -right-1 bg-orbit-accent p-1 rounded-full text-white scale-75">
                             <Icons.ScreenShare />
                           </div>
                        )}
                      </div>
                  )}
                  <div className="absolute bottom-3 left-3 bg-black/50 px-2 py-1 rounded text-[10px] text-white font-bold backdrop-blur-sm flex items-center z-10">
                      {mutedFlag && <span className="mr-1 text-red-500 scale-75"><Icons.MicOff /></span>}
                      {p.settings?.nickname || p.username}
                  </div>
                  <div className={`absolute inset-0 border-4 border-green-500 rounded-lg pointer-events-none transition-opacity duration-100 ${!isMuted && p.id === currentUser.id && isSpeaking ? 'opacity-100' : 'opacity-0'}`}></div>
                  {p.id !== currentUser.id && (
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center z-20 backdrop-blur-[2px]">
                          <div className="flex flex-col items-center space-y-2 w-3/4">
                              <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{t.volume}</span>
                              <input 
                                type="range" 
                                min="0" max="100" 
                                value={userVolumes[p.id] ?? 100}
                                onChange={(e) => handleVolumeChange(p.id, parseInt(e.target.value))}
                                className="w-full h-1.5 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-orbit-accent"
                              />
                              <span className="text-xs font-bold text-white">{userVolumes[p.id] ?? 100}%</span>
                          </div>
                      </div>
                  )}
              </div>
          );
          })}
        </div>

      </div>

      {/* Controls */}
      <div className="h-24 bg-orbit-900 border-t border-orbit-800 flex items-center justify-center space-x-4 pb-4 relative shadow-2xl">
        <button 
          onClick={onToggleMute} 
          className={`p-4 rounded-full transition-all shadow-lg ${!isMuted ? 'bg-orbit-700 text-white hover:bg-orbit-600' : 'bg-white text-black hover:bg-gray-200'}`}
          title={t.micTooltip}
        >
            {!isMuted ? <Icons.Mic /> : <Icons.MicOff />}
        </button>
        <button 
          onClick={() => setVideoOn(!videoOn)} 
          className={`p-4 rounded-full transition-all shadow-lg ${videoOn ? 'bg-white text-black' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
          title={lang === 'ru' ? 'Камера' : 'Camera'}
        >
            {videoOn ? <Icons.Video /> : <Icons.VideoOff />}
        </button>
        <button 
          onClick={toggleScreenShare}
          className={`p-4 rounded-full transition-all shadow-lg ${isScreenSharing ? 'bg-green-500 text-white' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
          title={lang === 'ru' ? 'Демонстрация экрана' : 'Screen Share'}
        >
          <Icons.ScreenShare />
        </button>
        <button onClick={onLeave} className="px-8 py-3 rounded-full bg-red-600 hover:bg-red-700 text-white font-black uppercase tracking-widest text-sm transition-all shadow-xl shadow-red-600/20 active:scale-95">
          {t.disconnect}
        </button>
      </div>
      
      <div className="absolute top-4 left-4 flex items-center space-x-3">
         <div className="bg-orbit-800/80 backdrop-blur px-3 py-1 rounded-full text-green-400 text-[10px] font-black uppercase tracking-widest border border-green-500/20 shadow-xl">
           <span className="inline-block w-2 h-2 bg-green-500 rounded-full mr-2 animate-pulse"></span>
           {t.connected}: {channel.name}
         </div>
         <VoiceTimer channelId={channel.id} lang={lang} />
      </div>
        </>
      )}

      <div ref={audioContainerRef} className="hidden">
        {participants.filter(p => p.id !== currentUser.id).map(p => (
          <audio
            key={p.id}
            autoPlay
            playsInline
            muted={false}
            ref={(el) => {
              if (el) {
                remoteAudioRefs.current.set(p.id, el);
                const stream = remoteAudioStreamsRef.current.get(p.id);
                if (stream && el.srcObject !== stream) el.srcObject = stream;
                el.volume = (userVolumes[p.id] ?? 100) / 100;
                el.muted = false;
                el.play().catch((err) => {
                  console.warn('[VoiceStage] audio.play failed', err?.name || err);
                  requestAnimationFrame(() => {
                    el.play().catch((retryErr) => {
                      console.warn('[VoiceStage] audio.play retry failed', retryErr?.name || retryErr);
                    });
                  });
                });
              } else {
                remoteAudioRefs.current.delete(p.id);
              }
            }}
          />
        ))}
      </div>
    </div>
  );
};
