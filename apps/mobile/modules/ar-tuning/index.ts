import { requireNativeModule } from 'expo';

export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical' | 'unknown';

type ArTuningNative = {
  getThermalState(): ThermalState;
  unlockArFrameRate(fps: number): Promise<number>;
};

const native = requireNativeModule<ArTuningNative>('ArTuning');

export const getThermalState = (): ThermalState => native.getThermalState();

/**
 * Lifts ViroKit's 30 fps render cap on devices newer than A12. Resolves to views patched
 * (0 = AR view not mounted yet, -1 = Viro not found). A patch on a private ivar: drop it when
 * ReactVision fixes the device check.
 */
export const unlockArFrameRate = (fps = 60): Promise<number> => native.unlockArFrameRate(fps);
