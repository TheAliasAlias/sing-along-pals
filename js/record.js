// Video recording (DESIGN §11): canvas.captureStream() + an
// AudioContext MediaStreamDestination tap feed MediaRecorder, played live
// so visuals and audio stay in sync. Everything is feature-detected —
// where unsupported (e.g. older iOS Safari) the caller hides the control.

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export function isVideoRecordingSupported() {
  try {
    return (
      typeof MediaRecorder !== "undefined" &&
      typeof HTMLCanvasElement !== "undefined" &&
      typeof HTMLCanvasElement.prototype.captureStream === "function" &&
      typeof AudioContext !== "undefined" &&
      typeof AudioContext.prototype.createMediaStreamDestination === "function"
    );
  } catch {
    return false;
  }
}

export function pickVideoMimeType() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return null;
  }
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export function videoFileExtension(mimeType) {
  return String(mimeType ?? "").includes("mp4") ? "mp4" : "webm";
}

/**
 * Start capturing. `tapNode` is a live AudioNode (the player's master bus)
 * that gets connected to a fresh MediaStreamDestination for this take.
 * Returns { stop(): Promise<Blob>, cancel(), mimeType }.
 */
export function startRecording({ ctx, canvas, tapNode, mimeType }) {
  const effectiveMime = mimeType ?? pickVideoMimeType();
  if (!effectiveMime) throw new Error("Video recording isn't supported in this browser.");

  const canvasStream = canvas.captureStream(30);
  const audioDest = ctx.createMediaStreamDestination();
  tapNode.connect(audioDest);

  const combined = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);
  const recorder = new MediaRecorder(combined, { mimeType: effectiveMime });
  const chunks = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };

  const finished = new Promise((resolve) => {
    recorder.onstop = () => {
      try {
        tapNode.disconnect(audioDest);
      } catch {
        // already disconnected
      }
      resolve(new Blob(chunks, { type: effectiveMime }));
    };
  });

  recorder.start(250);
  return {
    mimeType: effectiveMime,
    stop() {
      if (recorder.state !== "inactive") recorder.stop();
      return finished;
    },
    cancel() {
      chunks.length = 0;
      if (recorder.state !== "inactive") recorder.stop();
      return finished;
    },
  };
}
