import { requireOptionalNativeModule } from 'expo';

/** Четецът на приложенията на магазините — само на Android; другаде е null. */
export type StoreReader = {
  isEnabled(): boolean;
  installed(): string[];
  openAccessibilitySettings(): void;
  openAppInfo(): void;
  /** web: колко оферти от сайта на веригата вече имаме; тогава брошурите не се разлистват. */
  start(pkg: string, web: number): boolean;
  pending(): string[];
  read(pkg: string): Promise<string | null>;
  clear(pkg: string): boolean;
};

export default requireOptionalNativeModule<StoreReader>('StoreReader');
