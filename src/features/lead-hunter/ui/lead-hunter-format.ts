export function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 1 ? 4 : 2 }).format(value);
}

export function formatNumber(value: number) {
  return new Intl.NumberFormat("en-ZA").format(value);
}
