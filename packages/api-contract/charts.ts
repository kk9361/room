// Ratios here only control pixels; ledger calculations stay on the server in integer paise.
export const chartColors = ["#7346b5", "#289b89", "#e9a548", "#7198e5", "#d56a9a", "#8b91a5", "#4f657a", "#a5b950"];
export function linePoints(values: number[], width = 300, height = 140) {
  const maximum = Math.max(...values, 1);
  return values.map((value, index) => `${12 + index * (width - 24) / Math.max(values.length - 1, 1)},${height - 12 - value * (height - 24) / maximum}`).join(" ");
}
export function percentage(value: number, total: number) {
  return total ? `${(value * 100 / total).toFixed(1)}%` : "0%";
}
