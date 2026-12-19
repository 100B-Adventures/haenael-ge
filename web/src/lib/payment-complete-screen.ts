// 결제 완료 화면이 떠 있는 동안 true. 주소를 정리하면(/payment/success → /g/...) usePathname 으로는
// 결제 완료 화면인지 알 수 없어서, pathname 으로 "결제 화면"을 가리던 자리가 이 값을 함께 본다(2026-12-20).
// 화면이 사라지면(다른 곳으로 이동) false 로 돌아온다.

let active = false;
const listeners = new Set<() => void>();

export function setPaymentCompleteScreen(next: boolean): void {
  if (active === next) return;
  active = next;
  listeners.forEach((listener) => listener());
}

export function subscribePaymentCompleteScreen(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPaymentCompleteScreen(): boolean {
  return active;
}
