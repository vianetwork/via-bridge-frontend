/** `0xA1B2C3...9J0` for display. Address too short to gain stays whole. */
export function maskAddress(address: string, visibleStart = 6, visibleEnd = 4): string {
  if (address.length <= visibleStart + visibleEnd + 3) return address;
  return `${address.slice(0, visibleStart)}...${address.slice(-visibleEnd)}`;
}
