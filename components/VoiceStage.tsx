
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Channel, User } from '../types';
import { Icons } from './Icons';
import { translations } from '../translations';
import { backend } from '../services/backend';
import {
  Room,
  RoomEvent,
  ParticipantEvent,
  Track as LKTrack,
  LocalAudioTrack,
  RemoteAudioTrack,
  RemoteVideoTrack,
  LocalVideoTrack
} from 'livekit-client';

interface VoiceStageProps {
  lang: 'en' | 'ru';
  channel: Channel;
  currentUser: User;
  onLeave: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  collapsed?: boolean;
}

const VoiceTimer: React.FC<{ channelId: string }> = ({ channelId }) => {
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

const DEFAULT_REMOTE_VOLUME = 100;

const getApiBaseUrl = () => {
  const v = import.meta.env as any;
  const fromEnv =
    (v.VITE_API_URL as string | undefined) ||
    (v.VITE_API_BASE_URL as string | undefined) ||
    (v.VITE_SIGNALING_URL as string | undefined) ||
    (v.VITE_SOCKET_URL as string | undefined);
  return (fromEnv && String(fromEnv).trim()) ? String(fromEnv).trim() : 'http://localhost:3001';
};

type AudioAttachment = {
  userId: string;
  track: RemoteAudioTrack;
  el: HTMLAudioElement;
};

type LkUser = {
  identity: string;
  hasScreen: boolean;
  hasCam: boolean;
};

type DisplayUser = Pick<User, 'id' | 'username' | 'avatarUrl' | 'settings'>;

type ShareViewMode = 'none' | 'single' | 'grid';

export const VoiceStage: React.FC<VoiceStageProps> = ({ lang, channel, currentUser, onLeave, isMuted, onToggleMute, collapsed }) => {
  const [videoOn, setVideoOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [userVolumes, setUserVolumes] = useState<Record<string, number>>(() => currentUser.settings?.voiceVolumes || {});
  const [lkUsers, setLkUsers] = useState<LkUser[]>([]);
  const [localIdentity, setLocalIdentity] = useState<string>(currentUser.id);
  const [shareWithAudio, setShareWithAudio] = useState(true);
  const [shareViewMode, setShareViewMode] = useState<ShareViewMode>('single');
  const [selectedSharerId, setSelectedSharerId] = useState<string | null>(null);
  const [remoteSpeakingMap, setRemoteSpeakingMap] = useState<Record<string, boolean>>({});
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<string[]>([]);
  const [participants, setParticipants] = useState<User[]>(backend.getVoiceParticipants(channel.id));
  const [voiceStateTick, setVoiceStateTick] = useState(0);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [screenShareNotice, setScreenShareNotice] = useState<string | null>(null);
  const [screenLoading, setScreenLoading] = useState(false);

  const screenRef = useRef<HTMLVideoElement>(null);
  const screenContainerRef = useRef<HTMLDivElement>(null);
  const screenElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioContainerRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<Room | null>(null);
  const connectingRef = useRef(false);
  const audioAttachmentsRef = useRef<Map<string, AudioAttachment>>(new Map());
  const remoteCameraTracksRef = useRef<Map<string, RemoteVideoTrack>>(new Map());
  const remoteScreenTracksRef = useRef<Map<string, RemoteVideoTrack>>(new Map());
  const remoteAudioTracksRef = useRef<Map<string, Set<RemoteAudioTrack>>>(new Map());
  const localCameraTrackRef = useRef<LocalVideoTrack | null>(null);
  const localScreenTrackRef = useRef<LocalVideoTrack | null>(null);
  const localScreenVideoMediaRef = useRef<MediaStreamTrack | null>(null);
  const localScreenAudioMediaRef = useRef<MediaStreamTrack | null>(null);
  const localMicTrackRef = useRef<LocalAudioTrack | null>(null);
  const localMicRawTrackRef = useRef<MediaStreamTrack | null>(null);
  const micAudioContextRef = useRef<AudioContext | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micGateTimerRef = useRef<number | null>(null);
  const micGateOpenRef = useRef(false);
  const micThresholdRef = useRef(0.02);
  const micCalibrateRef = useRef<{ start: number; sum: number; count: number } | null>(null);
  const micDevLogRef = useRef<number>(0);
  const volumeSaveTimerRef = useRef<number | null>(null);
  const screenClearTimerRef = useRef<number | null>(null);
  const activeSharerIdRef = useRef<string | null>(null);
  const sharerIdsRef = useRef<string[]>([]);
  const userVolumesRef = useRef<Record<string, number>>(userVolumes);
  const isDeafenedRef = useRef(isDeafened);
  const isMutedRef = useRef(isMuted);
  const detachWarnedRef = useRef(false);

  const t = translations[lang];
  useEffect(() => {
    if (currentUser.settings?.voiceVolumes) {
      setUserVolumes(currentUser.settings.voiceVolumes);
    }
  }, [currentUser.settings?.voiceVolumes]);
  useEffect(() => {
    userVolumesRef.current = userVolumes;
  }, [userVolumes]);
  useEffect(() => {
    isDeafenedRef.current = isDeafened;
  }, [isDeafened]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const getParticipantState = useCallback((userId: string) => {
    return backend.getVoiceParticipantState?.(channel.id, userId) || null;
  }, [channel.id, voiceStateTick]);

  const getUserVolume = useCallback((userId: string) => {
    const stored = userVolumesRef.current[userId];
    if (Number.isFinite(stored)) return Math.max(0, Math.min(stored, 100));
    return DEFAULT_REMOTE_VOLUME;
  }, []);

  const updateRemoteSpeaking = useCallback((userId: string, speaking: boolean) => {
    setRemoteSpeakingMap((prev) => {
      if (prev[userId] === speaking) return prev;
      const next = { ...prev, [userId]: speaking };
      (backend as any).setVoiceSpeaking?.(userId, speaking);
      return next;
    });
  }, []);

  const applyRemoteVolume = useCallback((userId: string, forcedDeafen?: boolean) => {
    const volume = Math.min(getUserVolume(userId) / 100, 1);
    const muted = forcedDeafen ?? isDeafenedRef.current;
    audioAttachmentsRef.current.forEach((attachment) => {
      if (attachment.userId === userId) {
        attachment.el.volume = volume;
        attachment.el.muted = muted;
      }
    });
  }, [getUserVolume]);

  const attachAudioTrack = useCallback((userId: string, track: RemoteAudioTrack) => {
    if (audioAttachmentsRef.current.has(track.sid)) return;
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.muted = isDeafenedRef.current;
    audioEl.volume = Math.min(getUserVolume(userId) / 100, 1);
    audioContainerRef.current?.appendChild(audioEl);
    track.attach(audioEl);
    audioEl.play().catch(() => {});

    audioAttachmentsRef.current.set(track.sid, { track, userId, el: audioEl });
    const set = remoteAudioTracksRef.current.get(userId) || new Set<RemoteAudioTrack>();
    set.add(track);
    remoteAudioTracksRef.current.set(userId, set);
  }, [getUserVolume]);

  const safeDetach = useCallback((track: any, el?: Element | null) => {
    if (!track) return;
    try {
      const result = track.detach(el ?? undefined);
      if (Array.isArray(result)) {
        result.forEach((node) => node?.remove?.());
      } else if (result && typeof result.remove === 'function') {
        result.remove();
      } else if (result === undefined && import.meta.env.DEV && !detachWarnedRef.current) {
        console.info('[VoiceStage] detach returned undefined');
        detachWarnedRef.current = true;
      }
    } catch {}
  }, []);

  const detachAudioTrack = useCallback((userId: string, track: RemoteAudioTrack) => {
    const attachment = audioAttachmentsRef.current.get(track.sid);
    if (attachment) {
      safeDetach(track, attachment.el);
      attachment.el.srcObject = null;
      attachment.el.remove();
      audioAttachmentsRef.current.delete(track.sid);
    } else {
      safeDetach(track);
    }
    const set = remoteAudioTracksRef.current.get(userId);
    if (set) {
      set.delete(track);
      if (set.size === 0) remoteAudioTracksRef.current.delete(userId);
    }
  }, [safeDetach]);

  const updateAllVolumes = useCallback((forcedDeafen?: boolean) => {
    remoteAudioTracksRef.current.forEach((_tracks, userId) => {
      applyRemoteVolume(userId, forcedDeafen);
    });
  }, [applyRemoteVolume]);

  const attachVideoTrack = useCallback((track: RemoteVideoTrack | LocalVideoTrack | null, el: HTMLVideoElement | null) => {
    if (!track || !el) return;
    const existing = (el as any).__lkTrackSid as string | undefined;
    if (existing === track.sid) return;
    if (existing && (el as any).__lkTrack) {
      safeDetach((el as any).__lkTrack, el);
    }
    track.attach(el);
    (el as any).__lkTrackSid = track.sid;
    (el as any).__lkTrack = track;
  }, [safeDetach]);

  const fetchVoiceToken = useCallback(async () => {
    const base = getApiBaseUrl();
    const res = await fetch(`${base}/api/voice/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: currentUser.id, roomId: channel.id }),
      credentials: 'include'
    });
    if (!res.ok) {
      let err = `HTTP_${res.status}`;
      try {
        const data = await res.json();
        if (data?.error) err = data.error;
      } catch {}
      throw new Error(err);
    }
    const data = await res.json() as { url?: string; token?: string };
    const url = String(data?.url || '');
    const token = String(data?.token || '');
    if (!token || token === '[object Object]') {
      console.error('bad token payload', data);
      throw new Error('BAD_LIVEKIT_TOKEN');
    }
    return { url, token };
  }, [channel.id, currentUser.id]);

  const getPubs = useCallback((participant: any) => {
    return (participant?.trackPublications ?? participant?.tracks ?? new Map());
  }, []);

  const buildMicConstraints = useCallback(() => {
    const settings = currentUser.settings;
    return {
      echoCancellation: true,
      noiseSuppression: settings?.noiseSuppression ?? true,
      autoGainControl: false
    } as MediaTrackConstraints;
  }, [currentUser.settings]);

  const stopLocalMic = useCallback(() => {
    if (micGateTimerRef.current) {
      window.clearInterval(micGateTimerRef.current);
      micGateTimerRef.current = null;
    }
    micCalibrateRef.current = null;
    micGateOpenRef.current = false;
    if (localMicTrackRef.current) {
      try {
        roomRef.current?.localParticipant.unpublishTrack(localMicTrackRef.current);
      } catch {}
      localMicTrackRef.current.stop();
      localMicTrackRef.current = null;
    }
    if (localMicRawTrackRef.current) {
      localMicRawTrackRef.current.stop();
      localMicRawTrackRef.current = null;
    }
    if (micAudioContextRef.current) {
      micAudioContextRef.current.close().catch(() => {});
      micAudioContextRef.current = null;
    }
    micGainRef.current = null;
    micAnalyserRef.current = null;
  }, []);

  const startMicGate = useCallback(() => {
    const analyser = micAnalyserRef.current;
    const gain = micGainRef.current;
    const ctx = micAudioContextRef.current;
    if (!analyser || !gain || !ctx) return;

    analyser.fftSize = 1024;
    const buffer = new Float32Array(analyser.fftSize);
    const settings = currentUser.settings;
    const autoSensitivity = settings?.autoSensitivity ?? false;
    const manualThreshold = Math.max(0, Math.min((settings?.sensitivityThreshold ?? 10) / 100, 1)) * 0.2;
    micThresholdRef.current = Math.max(0.005, Math.min(manualThreshold, 0.12));
    if (autoSensitivity) {
      micCalibrateRef.current = { start: Date.now(), sum: 0, count: 0 };
    }

    if (micGateTimerRef.current) {
      window.clearInterval(micGateTimerRef.current);
    }
    micGateTimerRef.current = window.setInterval(() => {
      if (!micAnalyserRef.current || !micGainRef.current || !micAudioContextRef.current) return;
      micAnalyserRef.current.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (let i = 0; i < buffer.length; i += 1) {
        const v = buffer[i];
        sum += v * v;
      }
      const rms = Math.sqrt(sum / buffer.length);
      const cal = micCalibrateRef.current;
      if (cal && Date.now() - cal.start < 1500) {
        cal.sum += rms;
        cal.count += 1;
        const noiseFloor = cal.sum / Math.max(1, cal.count);
        micThresholdRef.current = Math.max(0.005, Math.min(noiseFloor * 2.5, 0.12));
      } else if (cal) {
        micCalibrateRef.current = null;
      }

      const threshold = micThresholdRef.current;
      const gateOpen = !isMutedRef.current && rms >= threshold;
      micGateOpenRef.current = gateOpen;
      const now = micAudioContextRef.current.currentTime;
      const timeConst = gateOpen ? 0.03 : 0.12;
      micGainRef.current.gain.setTargetAtTime(gateOpen ? 1 : 0, now, timeConst);
      setIsSpeaking(gateOpen);

      if (import.meta.env.DEV && Date.now() - micDevLogRef.current > 1500) {
        console.info('[VoiceStage] gate', `threshold=${threshold.toFixed(4)}`, `rms=${rms.toFixed(4)}`, `open=${gateOpen}`);
        micDevLogRef.current = Date.now();
      }
    }, 100);
  }, [currentUser.settings]);

  const startLocalMic = useCallback(async () => {
    if (!roomRef.current) return;
    await stopLocalMic();
    const constraints = buildMicConstraints();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
    const rawTrack = stream.getAudioTracks()[0];
    if (!rawTrack) return;
    localMicRawTrackRef.current = rawTrack;

    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(new MediaStream([rawTrack]));
    const analyser = ctx.createAnalyser();
    const gain = ctx.createGain();
    const dest = ctx.createMediaStreamDestination();
    source.connect(analyser);
    source.connect(gain);
    gain.connect(dest);

    micAudioContextRef.current = ctx;
    micAnalyserRef.current = analyser;
    micGainRef.current = gain;
    gain.gain.value = 1;

    const processedTrack = dest.stream.getAudioTracks()[0];
    if (!processedTrack) return;
    const localTrack = new LocalAudioTrack(processedTrack);
    localMicTrackRef.current = localTrack;
    await roomRef.current.localParticipant.publishTrack(localTrack);
    if (isMutedRef.current) {
      await localTrack.mute();
      gain.gain.value = 0;
      setIsSpeaking(false);
    } else {
      await localTrack.unmute();
    }
    startMicGate();
  }, [buildMicConstraints, startMicGate, stopLocalMic]);

  const updateLkUsers = useCallback((roomOverride?: Room | null) => {
    const room = roomOverride || roomRef.current;
    if (!room) return;
    const list: LkUser[] = [];
    const addParticipant = (participant: any, isLocal: boolean) => {
      const identity = String(participant.identity || (isLocal ? currentUser.id : '')).trim();
      if (!identity) return;
      let hasScreen = false;
      let hasCam = false;
      const pubs = getPubs(participant);
      Array.from(pubs.values()).forEach((pub: any) => {
        const source = pub?.source;
        if (source === LKTrack.Source.ScreenShare) hasScreen = true;
        if (source === LKTrack.Source.Camera) hasCam = true;
      });
      if (isLocal && localScreenTrackRef.current) hasScreen = true;
      if (!isLocal && remoteScreenTracksRef.current.has(identity)) hasScreen = true;
      if (isLocal && localCameraTrackRef.current) hasCam = true;
      if (!isLocal && remoteCameraTracksRef.current.has(identity)) hasCam = true;
      list.push({ identity, hasScreen, hasCam });
    };
    addParticipant(room.localParticipant, true);
    room.remoteParticipants.forEach((participant) => addParticipant(participant, false));
    setLkUsers(list);
  }, [currentUser.id, getPubs]);

  const stopScreenShare = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const pubs = getPubs(room.localParticipant);
    const toUnpublish = Array.from(pubs.values()).filter((pub: any) => {
      const source = pub?.source;
      return source === LKTrack.Source.ScreenShare || source === LKTrack.Source.ScreenShareAudio;
    });
    toUnpublish.forEach((pub) => {
      if (pub?.track) {
        if (import.meta.env.DEV) {
          console.info('[VoiceStage] unpublish screenshare', pub.source);
        }
        room.localParticipant.unpublishTrack(pub.track);
      }
    });
    localScreenVideoMediaRef.current?.stop();
    localScreenAudioMediaRef.current?.stop();
    localScreenVideoMediaRef.current = null;
    localScreenAudioMediaRef.current = null;
    localScreenTrackRef.current = null;
    setIsScreenSharing(false);
    setScreenShareNotice(null);
  }, [getPubs]);

  const startScreenShare = useCallback(async (withAudio: boolean) => {
    const room = roomRef.current;
    if (!room) return;
    setScreenShareNotice(null);
    let stream: MediaStream | null = null;
    let videoTrack: MediaStreamTrack | null = null;
    let audioTrack: MediaStreamTrack | null = null;
    let fallbackUsed = false;
    if (withAudio) {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true
        });
        videoTrack = stream.getVideoTracks()[0] || null;
        audioTrack = stream.getAudioTracks()[0] || null;
        if (!videoTrack) {
          stream.getTracks().forEach((t) => t.stop());
          stream = null;
        }
      } catch (err: any) {
        if (import.meta.env.DEV) {
          console.info('[VoiceStage] screenshare audio mode failed', err?.name, err?.message);
        }
      }
    }
    if (!stream) {
      fallbackUsed = withAudio;
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false
      });
      videoTrack = stream.getVideoTracks()[0] || null;
      audioTrack = stream.getAudioTracks()[0] || null;
    }
    if (!videoTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('SCREENSHARE_NO_VIDEO');
    }

    localScreenVideoMediaRef.current = videoTrack;
    localScreenAudioMediaRef.current = audioTrack;
    const localVideo = new LocalVideoTrack(videoTrack);
    await room.localParticipant.publishTrack(localVideo, { source: LKTrack.Source.ScreenShare });
    localScreenTrackRef.current = localVideo;
    setIsScreenSharing(true);
    if (import.meta.env.DEV) {
      console.info('[VoiceStage] publish screenshare video ok');
    }
    if (fallbackUsed) {
      setScreenShareNotice(lang === 'ru'
        ? 'Звук демонстрации не поддерживается в вашем браузере/режиме. Запущено без звука. Для звука выберите “Вкладка” и включите “Поделиться звуком вкладки”.'
        : 'Screenshare audio is not supported in your browser/mode. Started without audio. For audio, choose “Tab” and enable “Share tab audio”.');
    }

    if (withAudio && audioTrack) {
      try {
        const localAudio = new LocalAudioTrack(audioTrack);
        await room.localParticipant.publishTrack(localAudio, { source: LKTrack.Source.ScreenShareAudio });
        if (import.meta.env.DEV) {
          console.info('[VoiceStage] publish screenshare audio ok');
        }
      } catch (err) {
        if (import.meta.env.DEV) {
          console.info('[VoiceStage] publish screenshare audio fail', err);
        }
        setScreenShareNotice(lang === 'ru'
          ? 'Аудио демонстрации недоступно, видео продолжает работать'
          : 'Screenshare audio unavailable, video keeps working');
      }
    } else if (withAudio) {
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] publish screenshare audio fail', 'no audio track');
      }
      setScreenShareNotice(lang === 'ru'
        ? 'Аудио демонстрации недоступно, видео продолжает работать'
        : 'Screenshare audio unavailable, video keeps working');
    }

    videoTrack.onended = () => {
      void stopScreenShare().catch(() => {});
    };
  }, [lang, stopScreenShare]);

  const userLookup = useMemo(() => {
    return new Map(participants.map((user) => [user.id, user]));
  }, [participants]);

  const getDisplayUser = useCallback((identity: string): DisplayUser => {
    if (identity === currentUser.id) {
      return { id: currentUser.id, username: currentUser.username, avatarUrl: currentUser.avatarUrl, settings: currentUser.settings };
    }
    const found = userLookup.get(identity);
    if (found) {
      return { id: found.id, username: found.username, avatarUrl: found.avatarUrl, settings: found.settings };
    }
    const shortId = identity.slice(0, 6);
    return { id: identity, username: `Guest ${shortId}` };
  }, [currentUser, userLookup]);
  const connectRoom = useCallback(async () => {
    if (roomRef.current || connectingRef.current) return;
    connectingRef.current = true;
    if (import.meta.env.DEV) {
      console.info('[VoiceStage] room connect start');
    }
    const { url, token } = await fetchVoiceToken();
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false
      }
    });
    roomRef.current = room;

    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      const ids = speakers.map((p) => p.identity).filter(Boolean) as string[];
      setActiveSpeakerIds(ids);
      if (!localMicTrackRef.current) {
        setIsSpeaking(room.localParticipant.isSpeaking);
      }
      const next: Record<string, boolean> = {};
      ids.forEach((id) => {
        next[id] = true;
      });
      setRemoteSpeakingMap(next);
    });

    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      const userId = participant.identity;
      const audioTracks = remoteAudioTracksRef.current.get(userId);
      if (audioTracks) {
        audioTracks.forEach((track) => detachAudioTrack(userId, track));
      }
      remoteCameraTracksRef.current.delete(userId);
      remoteScreenTracksRef.current.delete(userId);
      updateRemoteSpeaking(userId, false);
      updateLkUsers();
    });

    const attachSpeakingListener = (participant: any) => {
      participant.on(ParticipantEvent.IsSpeakingChanged, () => {
        updateRemoteSpeaking(participant.identity, participant.isSpeaking);
      });
    };
    room.on(RoomEvent.ParticipantConnected, (participant) => {
      attachSpeakingListener(participant);
      updateLkUsers();
    });
    room.localParticipant.on(ParticipantEvent.IsSpeakingChanged, () => {
      if (!localMicTrackRef.current) {
        setIsSpeaking(room.localParticipant.isSpeaking);
      }
    });

    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] track subscribed', participant.identity, track.kind, track.source);
      }
      const userId = participant.identity;
      if (!userId) return;
      if (track.kind === LKTrack.Kind.Audio) {
        attachAudioTrack(userId, track as RemoteAudioTrack);
        applyRemoteVolume(userId);
      } else if (track.kind === LKTrack.Kind.Video) {
        if (track.source === LKTrack.Source.ScreenShare) {
          remoteScreenTracksRef.current.set(userId, track as RemoteVideoTrack);
        } else {
          remoteCameraTracksRef.current.set(userId, track as RemoteVideoTrack);
        }
        setVoiceStateTick((v) => v + 1);
      }
      updateLkUsers();
    });

    room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] track unsubscribed', participant.identity, track.kind, track.source);
      }
      const userId = participant.identity;
      if (!userId) return;
      if (track.kind === LKTrack.Kind.Audio) {
        detachAudioTrack(userId, track as RemoteAudioTrack);
      } else if (track.kind === LKTrack.Kind.Video) {
        if (track.source === LKTrack.Source.ScreenShare) {
          remoteScreenTracksRef.current.delete(userId);
        } else {
          remoteCameraTracksRef.current.delete(userId);
        }
        setVoiceStateTick((v) => v + 1);
      }
      updateLkUsers();
    });

    room.on(RoomEvent.LocalTrackPublished, (publication) => {
      if (publication.source === LKTrack.Source.Camera && publication.track) {
        localCameraTrackRef.current = publication.track as LocalVideoTrack;
      }
      if (publication.source === LKTrack.Source.ScreenShare && publication.track) {
        localScreenTrackRef.current = publication.track as LocalVideoTrack;
      }
      setVoiceStateTick((v) => v + 1);
      updateLkUsers();
    });

    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      if (publication.source === LKTrack.Source.Camera) {
        localCameraTrackRef.current = null;
      }
      if (publication.source === LKTrack.Source.ScreenShare) {
        localScreenTrackRef.current = null;
      }
      setVoiceStateTick((v) => v + 1);
      updateLkUsers();
    });

    await room.connect(String(url), String(token));
    if (import.meta.env.DEV) {
      console.info('[VoiceStage] room connect done');
    }
    setLocalIdentity(room.localParticipant.identity || currentUser.id);
    updateLkUsers(room);
    try {
      await room.startAudio();
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] startAudio ok');
      }
    } catch (err) {
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] startAudio fail', err);
      }
    }
    try {
      await startLocalMic();
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] mic enabled', `enabled=${!isMutedRef.current}`);
      }
    } catch (err) {
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] mic setup fail', err);
      }
    }
    room.remoteParticipants.forEach((participant) => attachSpeakingListener(participant));
    if (!localMicTrackRef.current) {
      setIsSpeaking(room.localParticipant.isSpeaking);
    }
    connectingRef.current = false;
  }, [applyRemoteVolume, attachAudioTrack, detachAudioTrack, fetchVoiceToken, updateLkUsers, updateRemoteSpeaking, currentUser.id, startLocalMic]);

  useEffect(() => {
    let active = true;
    setConnectionError(null);
    void (async () => {
      try {
        await connectRoom();
      } catch (err: any) {
        if (!active) return;
        setConnectionError(err?.message || 'connect_error');
      }
    })();
    return () => {
      active = false;
      const room = roomRef.current;
      if (import.meta.env.DEV) {
        console.info('[VoiceStage] room disconnect reason=cleanup');
      }
      stopLocalMic();
      void stopScreenShare().catch(() => {});
      roomRef.current = null;
      room?.disconnect();
      remoteCameraTracksRef.current.clear();
      remoteScreenTracksRef.current.clear();
      remoteAudioTracksRef.current.clear();
      audioAttachmentsRef.current.forEach((attachment) => {
        safeDetach(attachment.track, attachment.el);
        attachment.el.srcObject = null;
        attachment.el.remove();
      });
      audioAttachmentsRef.current.clear();
      connectingRef.current = false;
    };
  }, [connectRoom, stopScreenShare, safeDetach, stopLocalMic]);
  useEffect(() => {
    backend.joinVoiceChannel?.(channel.id, currentUser.id);
    return () => {
      backend.leaveVoiceChannel?.(currentUser.id);
    };
  }, [channel.id, currentUser.id]);

  useEffect(() => {
    const refreshParticipants = () => {
      setParticipants(backend.getVoiceParticipants(channel.id));
      setVoiceStateTick((v) => v + 1);
    };
    const unsubGlobal = backend.subscribe('serversUpdated', refreshParticipants);
    refreshParticipants();
    return () => {
      unsubGlobal();
    };
  }, [channel.id]);

  useEffect(() => {
    roomRef.current?.localParticipant.setCameraEnabled(videoOn).catch(() => {});
  }, [videoOn]);

  useEffect(() => {
    updateAllVolumes();
  }, [updateAllVolumes, isDeafened, userVolumes]);

  useEffect(() => {
    if (localMicTrackRef.current) {
      if (isMuted) {
        void localMicTrackRef.current.mute();
      } else {
        void localMicTrackRef.current.unmute();
      }
      if (micGainRef.current) {
        micGainRef.current.gain.setTargetAtTime(isMuted ? 0 : 1, micAudioContextRef.current?.currentTime || 0, 0.03);
      }
      if (isMuted) {
        setIsSpeaking(false);
      }
    }
  }, [isMuted]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const id = window.setInterval(() => {
      console.info('[VoiceStage] activeSpeakers', activeSpeakerIds);
    }, 4000);
    return () => window.clearInterval(id);
  }, [activeSpeakerIds]);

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
    const onPointer = () => roomRef.current?.startAudio().catch(() => {});
    const onKey = () => roomRef.current?.startAudio().catch(() => {});
    window.addEventListener('pointerdown', onPointer, { once: true });
    window.addEventListener('keydown', onKey, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const scheduleSaveVolumes = useCallback((next: Record<string, number>) => {
    if (!backend.updateUser) return;
    if (volumeSaveTimerRef.current) {
      window.clearTimeout(volumeSaveTimerRef.current);
    }
    volumeSaveTimerRef.current = window.setTimeout(() => {
      backend.updateUser(currentUser.id, { voiceVolumes: next }).catch(() => {});
      volumeSaveTimerRef.current = null;
    }, 500);
  }, [currentUser.id]);

  const handleVolumeChange = (userId: string, val: number) => {
    const next = Math.max(0, Math.min(val, 100));
    setUserVolumes(prev => {
      const updated = { ...prev, [userId]: next };
      scheduleSaveVolumes(updated);
      return updated;
    });
  };

  const sharerIds = useMemo(() => {
    const ids = lkUsers.filter((u) => u.hasScreen).map((u) => u.identity);
    if (ids.includes(localIdentity)) {
      return [localIdentity, ...ids.filter((id) => id !== localIdentity)];
    }
    return ids;
  }, [lkUsers, localIdentity]);

  useEffect(() => {
    if (selectedSharerId && !sharerIds.includes(selectedSharerId)) {
      setSelectedSharerId(null);
    }
  }, [selectedSharerId, sharerIds]);

  const activeSharerId = (selectedSharerId ?? sharerIds[0]) || null;

  const screenElRef = useCallback((id: string) => {
    return (el: HTMLVideoElement | null) => {
      if (!el) {
        const existing = screenElsRef.current.get(id);
        if (existing) {
          existing.srcObject = null;
        }
        screenElsRef.current.delete(id);
        return;
      }
      screenElsRef.current.set(id, el);
    };
  }, []);

  useEffect(() => {
    activeSharerIdRef.current = activeSharerId;
  }, [activeSharerId]);
  useEffect(() => {
    sharerIdsRef.current = sharerIds;
  }, [sharerIds]);

  useEffect(() => {
    if (shareViewMode !== 'single') {
      if (screenRef.current) {
        screenRef.current.srcObject = null;
      }
      setScreenLoading(false);
      return;
    }
    if (!screenRef.current) return;
    if (screenClearTimerRef.current) {
      window.clearTimeout(screenClearTimerRef.current);
      screenClearTimerRef.current = null;
    }
    if (sharerIds.length === 0) {
      setScreenLoading(false);
      screenClearTimerRef.current = window.setTimeout(() => {
        if (!screenRef.current) return;
        if (sharerIdsRef.current.length === 0) {
          screenRef.current.srcObject = null;
        }
      }, 700);
      return;
    }
    if (!activeSharerId) {
      return;
    }
    const track = activeSharerId === localIdentity
      ? localScreenTrackRef.current
      : remoteScreenTracksRef.current.get(activeSharerId);
    if (!track) {
      setScreenLoading(true);
      return;
    }
    attachVideoTrack(track, screenRef.current);
    setScreenLoading(false);
  }, [sharerIds, activeSharerId, localIdentity, attachVideoTrack, voiceStateTick, shareViewMode]);

  useEffect(() => {
    if (shareViewMode !== 'grid') return;
    sharerIds.forEach((id) => {
      const el = screenElsRef.current.get(id);
      if (!el) return;
      const track = id === localIdentity
        ? localScreenTrackRef.current
        : remoteScreenTracksRef.current.get(id);
      if (track) {
        attachVideoTrack(track, el);
      } else {
        el.srcObject = null;
      }
    });
  }, [shareViewMode, sharerIds, localIdentity, attachVideoTrack, voiceStateTick]);

  const toggleScreenShare = (withAudio: boolean) => {
    if (isScreenSharing) {
      void stopScreenShare().catch(() => {});
      return;
    }
    void startScreenShare(withAudio).catch((err) => {
      console.warn('[VoiceStage] screenshare failed', err);
      setIsScreenSharing(false);
    });
  };

  const toggleMic = async () => {
    const room = roomRef.current;
    if (!room) return;
    const nextMuted = !isMuted;
    if (localMicTrackRef.current) {
      if (nextMuted) {
        void localMicTrackRef.current.mute();
      } else {
        void localMicTrackRef.current.unmute();
      }
      if (micGainRef.current) {
        micGainRef.current.gain.setTargetAtTime(nextMuted ? 0 : 1, micAudioContextRef.current?.currentTime || 0, 0.03);
      }
      if (nextMuted) {
        setIsSpeaking(false);
      }
    } else {
      await room.localParticipant.setMicrophoneEnabled(!nextMuted).catch(() => {});
    }
    onToggleMute();
  };

  const toggleDeafen = () => {
    const next = !isDeafened;
    setIsDeafened(next);
    updateAllVolumes(next);
  };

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

  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const handleLeave = () => {
    if (import.meta.env.DEV) {
      console.info('[VoiceStage] room disconnect reason=leave');
    }
    stopLocalMic();
    roomRef.current?.disconnect();
    roomRef.current = null;
    backend.leaveVoiceChannel?.(currentUser.id);
    onLeave();
  };

  const isCollapsed = !!collapsed;
  const isShowingScreenShare = sharerIds.length > 0 && shareViewMode !== 'none';
  const shareModeControls = (
    <div className="flex items-center bg-orbit-900/80 border border-orbit-700 rounded-full p-1 backdrop-blur-md">
      <button
        onClick={() => setShareViewMode('none')}
        className={`px-3 py-2 md:py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all min-h-[44px] ${shareViewMode === 'none' ? 'bg-orbit-accent text-white' : 'text-gray-300 hover:text-white'}`}
      >
        {lang === 'ru' ? 'Скрыть' : 'Hide'}
      </button>
      <button
        onClick={() => setShareViewMode('single')}
        className={`px-3 py-2 md:py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all min-h-[44px] ${shareViewMode === 'single' ? 'bg-orbit-accent text-white' : 'text-gray-300 hover:text-white'}`}
      >
        {lang === 'ru' ? 'Одна' : 'Single'}
      </button>
      <button
        onClick={() => setShareViewMode('grid')}
        className={`px-3 py-2 md:py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all min-h-[44px] ${shareViewMode === 'grid' ? 'bg-orbit-accent text-white' : 'text-gray-300 hover:text-white'}`}
      >
        {lang === 'ru' ? 'Сетка' : 'Grid'}
      </button>
    </div>
  );

  return (
    <div className={isCollapsed ? 'w-80 bg-orbit-900/95 border border-orbit-700 rounded-2xl shadow-2xl' : 'flex-1 bg-black flex flex-col relative overflow-hidden h-full'}>
      {isCollapsed ? (
        <div className="p-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-black text-green-500 uppercase tracking-widest">
              {lang === 'ru' ? 'ГОЛОС' : 'VOICE'}
            </div>
            <div className="text-sm font-bold text-white truncate">{channel.name}</div>
            <div className="text-[10px] text-gray-400">
              {lkUsers.length} {lang === 'ru' ? 'участ.' : 'members'}
            </div>
          </div>
          <div className="flex items-center space-x-1">
            <button
              onClick={toggleMic}
              className={`p-2 rounded-lg transition-all ${!isMuted ? 'bg-orbit-700 text-white hover:bg-orbit-600' : 'bg-white text-black hover:bg-gray-200'}`}
              title={t.micTooltip}
            >
              {!isMuted ? <Icons.Mic /> : <Icons.MicOff />}
            </button>
            <button
              onClick={toggleDeafen}
              className={`p-2 rounded-lg transition-all ${isDeafened ? 'bg-red-500 text-white' : 'bg-orbit-700 text-gray-300 hover:text-white hover:bg-orbit-600'}`}
              title={lang === 'ru' ? 'Оглушить' : 'Deafen'}
            >
              <Icons.Headphones />
            </button>
            <button
              onClick={() => setShareWithAudio((prev) => !prev)}
              className={`p-2 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-all ${shareWithAudio ? 'bg-orbit-600 text-white' : 'bg-orbit-800 text-gray-300 hover:text-white'}`}
              title={lang === 'ru' ? (shareWithAudio ? 'Демонстрация со звуком' : 'Демонстрация без звука') : (shareWithAudio ? 'Share with audio' : 'Share video only')}
            >
              {shareWithAudio ? 'Audio' : 'Video'}
            </button>
            <button
              onClick={() => toggleScreenShare(shareWithAudio)}
              className={`p-2 rounded-lg transition-all ${isScreenSharing ? 'bg-green-500 text-white' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
              title={lang === 'ru' ? 'Демонстрация экрана' : 'Screen Share'}
            >
              <Icons.ScreenShare />
            </button>
            <button onClick={handleLeave} className="p-2 rounded-lg bg-red-600/20 text-red-500 hover:bg-red-600 hover:text-white transition-all">
              <Icons.X />
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 p-3 md:p-4 flex flex-col items-center justify-center gap-4 overflow-y-auto">
            {connectionError && (
              <div className="w-full max-w-md bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-4 py-2 rounded-xl">
                {lang === 'ru' ? 'Ошибка подключения к LiveKit:' : 'LiveKit connection error:'} {connectionError}
              </div>
            )}
            {screenShareNotice && (
              <div className="w-full max-w-md bg-yellow-500/10 border border-yellow-500/30 text-yellow-200 text-xs px-4 py-2 rounded-xl">
                {screenShareNotice}
              </div>
            )}

            {sharerIds.length > 0 && (
              <div className="w-full max-w-7xl mx-auto flex flex-col gap-3 flex-1">
                <div className="flex flex-wrap items-center gap-2 sticky top-2 z-20 md:static bg-orbit-900/70 md:bg-transparent px-2 py-1 rounded-full md:rounded-none backdrop-blur md:backdrop-blur-0">
                  {shareViewMode !== 'single' && shareModeControls}

                  {sharerIds.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {sharerIds.map((id) => {
                        const user = getDisplayUser(id);
                        const isActive = id === (selectedSharerId ?? sharerIds[0]);
                        return (
                          <button
                            key={id}
                            onClick={() => {
                              setSelectedSharerId(id);
                              setShareViewMode('single');
                            }}
                            className={`flex items-center gap-2 px-2 py-1 rounded-full border text-[10px] font-bold transition-all ${isActive ? 'border-orbit-accent bg-orbit-accent/20 text-white' : 'border-orbit-700 text-gray-300 hover:text-white hover:border-orbit-600'}`}
                          >
                            {user.avatarUrl && (
                              <img src={user.avatarUrl} className="w-4 h-4 rounded-full" />
                            )}
                            <span>{user.settings?.nickname || user.username}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {shareViewMode === 'none' && (
                  <div className="w-full bg-orbit-900/80 border border-orbit-700 rounded-2xl px-4 py-3 text-xs text-gray-300 flex items-center justify-between">
                    <span>{lang === 'ru' ? `Демонстрации скрыты (${sharerIds.length})` : `Shares hidden (${sharerIds.length})`}</span>
                    <button
                      onClick={() => setShareViewMode('single')}
                      className="px-3 py-1 rounded-full bg-orbit-accent text-white text-[10px] font-black uppercase tracking-widest"
                    >
                      {lang === 'ru' ? 'Показать' : 'Show'}
                    </button>
                  </div>
                )}

                {shareViewMode === 'single' && activeSharerId && (
                  <div
                    ref={screenContainerRef}
                    className={`w-full ${isFullscreen ? 'h-full max-w-full' : ''} bg-orbit-900 rounded-2xl border-2 border-orbit-accent shadow-2xl relative overflow-hidden flex items-center justify-center animate-in zoom-in-95 duration-300 group`}
                    style={isFullscreen ? undefined : { height: 'min(65vh, 720px)' }}
                  >
                    <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20">
                      {shareModeControls}
                    </div>
                    <video key={activeSharerId || 'none'} ref={screenRef} autoPlay playsInline muted className="w-full h-full object-contain" />
                    {screenLoading && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-xs font-bold uppercase tracking-widest">
                        {lang === 'ru' ? 'Загрузка демонстрации…' : 'Loading share…'}
                      </div>
                    )}
                    <div className="absolute top-4 left-4 bg-orbit-accent px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest text-white shadow-lg flex items-center opacity-100 group-hover:opacity-100 transition-opacity">
                      <span className="mr-2 animate-pulse"><Icons.ScreenShare /></span>
                      {lang === 'ru' ? 'Демонстрация экрана' : 'Screen share'}
                    </div>
                    <div className="absolute top-4 right-4 flex items-center space-x-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={toggleFullscreen} className="bg-black/60 hover:bg-orbit-accent text-white p-2 rounded-lg backdrop-blur-md transition-all">
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path></svg>
                      </button>
                    </div>
                  </div>
                )}

                {shareViewMode === 'grid' && (
                  <div className="w-full max-w-7xl mx-auto grid gap-4 grid-cols-1 sm:grid-cols-2">
                    {sharerIds.map((id) => {
                      const user = getDisplayUser(id);
                      return (
                        <div key={id} className="w-full aspect-video rounded-2xl overflow-hidden border border-orbit-700 bg-orbit-900 shadow-2xl relative">
                          <video
                            ref={screenElRef(id)}
                            autoPlay
                            playsInline
                            muted
                            className="w-full h-full object-contain bg-black"
                          />
                          <div className="absolute bottom-2 left-2 bg-black/60 px-2 py-1 rounded text-[10px] text-white font-bold backdrop-blur-sm">
                            {user.settings?.nickname || user.username}
                          </div>
                          <button
                            onClick={() => {
                              setSelectedSharerId(id);
                              setShareViewMode('single');
                            }}
                            className="absolute bottom-2 right-2 px-2 py-1 rounded-full bg-orbit-accent text-white text-[10px] font-black uppercase tracking-widest"
                          >
                            {lang === 'ru' ? 'В фокус' : 'Focus'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap items-center justify-center gap-4 w-full">
              {lkUsers.map(entry => {
                const displayUser = getDisplayUser(entry.identity);
                const state = getParticipantState(entry.identity);
                const isLocal = entry.identity === localIdentity;
                const mutedFlag = isLocal ? isMuted : !!state?.muted;
                const isUserSpeaking = isLocal ? isSpeaking : (remoteSpeakingMap[entry.identity] ?? false);
                const cameraTrack = isLocal ? localCameraTrackRef.current : remoteCameraTracksRef.current.get(entry.identity);
                return (
                  <div key={entry.identity} className={`w-full aspect-video md:aspect-auto ${isShowingScreenShare ? 'md:w-[200px] md:h-[130px]' : 'md:w-[300px] md:h-[200px]'} bg-orbit-800 rounded-lg border border-orbit-700 relative overflow-hidden flex items-center justify-center shadow-2xl transition-all duration-500 group`}>
                    {cameraTrack ? (
                      <video
                        autoPlay
                        playsInline
                        muted={isLocal}
                        className="w-full h-full object-cover"
                        ref={(el) => attachVideoTrack(cameraTrack, el)}
                      />
                    ) : (
                      <div className="relative">
                        <img src={displayUser.avatarUrl} className={`${isShowingScreenShare ? 'w-12 h-12' : 'w-20 h-20'} rounded-full border-2 border-orbit-700 shadow-xl transition-all`} />
                        {isLocal && isScreenSharing && (
                          <div className="absolute -bottom-1 -right-1 bg-orbit-accent p-1 rounded-full text-white scale-75">
                            <Icons.ScreenShare />
                          </div>
                        )}
                      </div>
                    )}
                    <div className="absolute bottom-3 left-3 bg-black/50 px-2 py-1 rounded text-[10px] text-white font-bold backdrop-blur-sm flex items-center z-10">
                      {mutedFlag && <span className="mr-1 text-red-500 scale-75"><Icons.MicOff /></span>}
                      {displayUser.settings?.nickname || displayUser.username}
                    </div>
                    <div className={`absolute inset-0 border-4 border-green-500 rounded-lg pointer-events-none transition-opacity duration-100 ${!mutedFlag && isUserSpeaking ? 'opacity-100' : 'opacity-0'}`}></div>
                    {!isLocal && (
                      <div className="absolute inset-0 bg-black/60 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center z-20 backdrop-blur-[2px]">
                        <div className="flex flex-col items-center space-y-2 w-3/4">
                          <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{t.volume}</span>
                          <input
                            type="range"
                            min="0" max="100"
                            value={getUserVolume(entry.identity)}
                            onChange={(e) => handleVolumeChange(entry.identity, parseInt(e.target.value))}
                            className="w-full h-1.5 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-orbit-accent"
                          />
                          <span className="text-xs font-bold text-white">{getUserVolume(entry.identity)}%</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="min-h-[72px] md:h-24 bg-orbit-900 border-t border-orbit-800 flex items-center justify-center flex-wrap gap-2 md:gap-4 pb-4 px-3 md:px-0 sticky bottom-0 md:static relative shadow-2xl">
            <button
              onClick={toggleMic}
              className={`p-4 rounded-full transition-all shadow-lg min-w-[44px] min-h-[44px] ${!isMuted ? 'bg-orbit-700 text-white hover:bg-orbit-600' : 'bg-white text-black hover:bg-gray-200'}`}
              title={t.micTooltip}
            >
              {!isMuted ? <Icons.Mic /> : <Icons.MicOff />}
            </button>
            <button
              onClick={toggleDeafen}
              className={`p-4 rounded-full transition-all shadow-lg min-w-[44px] min-h-[44px] ${isDeafened ? 'bg-red-500 text-white' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
              title={lang === 'ru' ? 'Оглушить' : 'Deafen'}
            >
              <Icons.Headphones />
            </button>
            <button
              onClick={() => setShareWithAudio((prev) => !prev)}
              className={`px-4 py-3 rounded-full text-xs font-black uppercase tracking-widest transition-all shadow-lg min-h-[44px] ${shareWithAudio ? 'bg-orbit-600 text-white' : 'bg-orbit-800 text-gray-300 hover:text-white'}`}
              title={lang === 'ru' ? (shareWithAudio ? 'Демонстрация со звуком' : 'Демонстрация без звука') : (shareWithAudio ? 'Share with audio' : 'Share video only')}
            >
              {shareWithAudio ? (lang === 'ru' ? 'Со звуком' : 'With audio') : (lang === 'ru' ? 'Только видео' : 'Video only')}
            </button>
            <button
              onClick={() => setVideoOn(!videoOn)}
              className={`p-4 rounded-full transition-all shadow-lg min-w-[44px] min-h-[44px] ${videoOn ? 'bg-white text-black' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
              title={lang === 'ru' ? 'Камера' : 'Camera'}
            >
              {videoOn ? <Icons.Video /> : <Icons.VideoOff />}
            </button>
            <button
              onClick={() => toggleScreenShare(shareWithAudio)}
              className={`p-4 rounded-full transition-all shadow-lg min-w-[44px] min-h-[44px] ${isScreenSharing ? 'bg-green-500 text-white' : 'bg-orbit-700 text-white hover:bg-orbit-600'}`}
              title={lang === 'ru' ? 'Демонстрация экрана' : 'Screen Share'}
            >
              <Icons.ScreenShare />
            </button>
            <button onClick={handleLeave} className="px-8 py-3 rounded-full bg-red-600 hover:bg-red-700 text-white font-black uppercase tracking-widest text-sm transition-all shadow-xl shadow-red-600/20 active:scale-95">
              {t.disconnect}
            </button>
          </div>

          <div className="absolute top-4 left-4 flex items-center space-x-3">
            <div className="bg-orbit-800/80 backdrop-blur px-3 py-1 rounded-full text-green-400 text-[10px] font-black uppercase tracking-widest border border-green-500/20 shadow-xl">
              <span className="inline-block w-2 h-2 bg-green-500 rounded-full mr-2 animate-pulse"></span>
              {t.connected}: {channel.name}
            </div>
            <VoiceTimer channelId={channel.id} />
          </div>
        </>
      )}

      <div ref={audioContainerRef} className="hidden" />
    </div>
  );
};
