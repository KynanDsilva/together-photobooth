export type Facing = 'user' | 'environment';

export type Camera = {
  video: HTMLVideoElement;
  stream: MediaStream;
  facing: Facing;
  stop(): void;
};

/**
 * Opens the camera into a hidden <video>. It stays in the DOM because iOS Safari stops
 * delivering frames to video elements that aren't attached.
 */
export async function openCamera(facing: Facing = 'user'): Promise<Camera> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(location.protocol === 'https:' || location.hostname === 'localhost'
      ? 'This browser can’t use the camera.'
      : 'The camera only works over https:// (or on localhost).');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  });
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.srcObject = stream;
  Object.assign(video.style, {
    position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none',
  });
  document.body.appendChild(video);
  await video.play().catch(() => undefined);
  await new Promise<void>((res) => {
    if (video.readyState >= 2 && video.videoWidth) return res();
    video.addEventListener('loadeddata', () => res(), { once: true });
  });
  return {
    video, stream, facing,
    stop() {
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      video.remove();
    },
  };
}

export async function hasSecondCamera() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput').length > 1;
  } catch {
    return false;
  }
}

export function cameraErrorText(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError') return 'Camera permission was blocked. Allow it in your browser’s site settings, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found on this device.';
  if (name === 'NotReadableError') return 'Your camera is busy in another app (a video call?). Close it and try again.';
  return (e as Error)?.message || 'Couldn’t start the camera.';
}
