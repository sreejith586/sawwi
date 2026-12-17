// The demo store's sample demand file (D-110): a "sleeping orders" export in the shape a Aramex or
// Infor export takes, raw lines with repeats, for the mock Business Central's items (D-29). Its
// open purchase orders cover part of it: PO-7003 (FAN-1200, Jeddah), PO-7001 and PO-7004
// (AC-18K, Riyadh). SPK-900 isn't in Business Central, to show an unmatched code.

export const DEMO_DEMAND_FILE = "sleeping-orders-sample.xlsx";

const ROWS: [string, string, string, string, number, number][] = [
  ["SO-55001", "FAN-1200", "Ceiling fan 1200 mm", "Jeddah", 25, 5],
  ["SO-55002", "FAN-1200", "Ceiling fan 1200 mm", "Jeddah", 20, 5],
  ["SO-55003", "FAN-1200", "Ceiling fan 1200 mm", "Riyadh", 12, 0],
  ["SO-55004", "LED-40", "LED panel 40 W", "Riyadh", 80, 30],
  ["SO-55005", "LED-40", "LED panel 40 W", "Jeddah", 40, 0],
  ["SO-55006", "AC-18K", "Split AC 18,000 BTU", "Riyadh", 15, 1],
  ["SO-55007", "AC-18K", "Split AC 18,000 BTU", "Riyadh", 3, 1],
  ["SO-55008", "CBL-25", "Cable roll 2.5 mm, 100 m", "Jeddah", 30, 10],
  ["SO-55009", "SPK-900", "Bluetooth speaker", "Riyadh", 6, 0],
];

export function demoDemandTable(): { headers: string[]; rows: string[][] } {
  return {
    headers: ["Order No", "Item Code", "Item Description", "Warehouse", "Pending Qty", "On Hand"],
    rows: ROWS.map((r) => r.map(String)),
  };
}
