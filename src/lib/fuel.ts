// Tesla-style fuel meter: burns fuel as you drive (speed-aware), resets on fill-ups,
// learns your real MPG from the gas log, and prices a fill-up from your last receipt.
import type { GarageCar, GasEntry } from '../state/store';
import { M_PER_MI } from './geo';

/** MPG between full fill-ups using the app's own odometer. */
export function realMpg(gas: GasEntry[], carId?: string) {
  const mine = gas.filter((g) => !carId || !g.carId || g.carId === carId);
  const fulls = mine.filter((g) => g.full).sort((a, b) => a.at - b.at);
  if (fulls.length < 2) return null;
  const first = fulls[0], last = fulls[fulls.length - 1];
  const gallons = mine.filter((g) => g.at > first.at && g.at <= last.at).reduce((a, g) => a + g.gallons, 0);
  const miles = (last.odo - first.odo) / M_PER_MI;
  return gallons > 0 && miles > 5 ? miles / gallons : null;
}

/** Rough efficiency curve vs the car's combined rating: stop-go burns more, 45–65 mph is best, 75+ drops. */
export function speedFactor(ms: number) {
  const mph = ms * 2.23694;
  if (mph < 5) return 0.55;
  if (mph < 25) return 0.8;
  if (mph < 40) return 0.92;
  if (mph < 66) return 1.08;
  if (mph < 76) return 0.97;
  return 0.85;
}

export const baseMpg = (car: GarageCar, gas: GasEntry[]) => realMpg(gas, car.id) ?? car.mpg;

/** gallons burned over `meters` at `speed` */
export const burn = (car: GarageCar, gas: GasEntry[], meters: number, speed: number) =>
  meters / (baseMpg(car, gas) * speedFactor(speed) * M_PER_MI);

export function fuelState(car: GarageCar, frac: number, gas: GasEntry[]) {
  const mpg = baseMpg(car, gas);
  const gallonsLeft = Math.max(0, car.tankGal * frac);
  const lastPrice = gas.find((g) => g.pricePerGal > 0)?.pricePerGal ?? null;
  const fillGallons = Math.max(0, car.tankGal - gallonsLeft);
  return {
    mpg,
    learned: realMpg(gas, car.id) != null,
    gallonsLeft,
    pct: Math.round(frac * 100),
    rangeM: gallonsLeft * mpg * M_PER_MI,
    fillGallons,
    pricePerGal: lastPrice,
    fillCost: lastPrice != null ? fillGallons * lastPrice : null,
  };
}

/** Pull gallons / price per gallon / total out of receipt text. */
export function parseReceipt(text: string) {
  const t = text.replace(/,/g, '.').toUpperCase();
  const num = (re: RegExp) => { const m = re.exec(t); return m ? parseFloat(m[1]) : null; };
  const gallons =
    num(/(\d{1,2}\.\d{2,3})\s*(?:GAL|G\b|GALLONS)/) ??
    num(/(?:GALLONS|GAL|VOLUME|QTY)[^\d]{0,12}(\d{1,2}\.\d{2,3})/);
  const ppg =
    num(/(\d\.\d{2,3})\s*\/\s*(?:GAL|G)\b/) ??
    num(/(?:PRICE\s*\/?\s*GAL|PRICE\/G|PPG|\$\/GAL|UNIT PRICE|PRICE)[^\d]{0,12}(\d\.\d{2,3})/);
  const total =
    num(/(?:TOTAL|SALE|AMOUNT|FUEL SALE|PURCHASE)[^\d]{0,15}\$?\s*(\d{1,3}\.\d{2})/) ??
    num(/\$\s*(\d{1,3}\.\d{2})/);
  let g = gallons, p = ppg;
  if (g == null && p && total) g = Math.round((total / p) * 1000) / 1000;
  if (p == null && g && total) p = Math.round((total / g) * 1000) / 1000;
  return { gallons: g, pricePerGal: p, total };
}
