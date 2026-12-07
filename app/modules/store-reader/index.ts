import { requireOptionalNativeModule } from 'expo';

/** Четецът на приложенията на магазините — само на Android; другаде е null. */
export type StoreReader = {
  isEnabled(): boolean;
  installed(): string[];
  openAccessibilitySettings(): void;
  openAppInfo(): void;
  start(pkg: string): boolean;
  pending(): string[];
  read(pkg: string): Promise<string | null>;
  clear(pkg: string): boolean;
};

export default requireOptionalNativeModule<StoreReader>('StoreReader');
