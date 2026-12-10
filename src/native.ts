// Bridge to the Kotlin side (android/app/src/main/java/com/blinkwing/game/blink).
import { NativeEventEmitter, NativeModules, requireNativeComponent, ViewProps } from 'react-native';

type BlinkwingNative = {
  /** Records the app window for durationMs and saves an MP4 to Movies/Blinkwing. */
  recordScreen(durationMs: number): Promise<{ uri: string; name: string; bytes: number }>;
  shareVideo(uri: string): Promise<void>;
  openVideo(uri: string): Promise<void>;
  addListener(event: string): void;
  removeListeners(count: number): void;
};

export const Blinkwing: BlinkwingNative = NativeModules.Blinkwing;
export const blinkEvents = new NativeEventEmitter(NativeModules.Blinkwing);

/** Eye sample emitted ~20-30x a second by the camera view. */
export type EyeEvent = { face: boolean; score: number };
export const EYE_EVENT = 'BlinkwingEye';
export const CAM_ERROR_EVENT = 'BlinkwingCameraError';

export const BlinkCameraView = requireNativeComponent<ViewProps>('BlinkCameraView');
