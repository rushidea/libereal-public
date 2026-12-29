export const HAZARDOUS_UNORDERABLE_MESSAGE = '该产品无法订购，请联系客服';

export function openSupportConsultation(fallbackNavigate?: () => void): boolean {
  if (typeof document !== 'undefined') {
    const launcher = document.querySelector<HTMLElement>(
      '[data-native-support-widget="true"] [data-support-launcher="true"]',
    );
    if (launcher) {
      launcher.click();
      return true;
    }
  }
  fallbackNavigate?.();
  return false;
}
