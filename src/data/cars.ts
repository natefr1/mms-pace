// Basic car catalogue. Tank (US gal) and combined MPG are approximate EPA-ish figures —
// every value is editable per car in the Garage, so treat these as starting points.
export type CarModel = {
  id: string;
  make: string;
  model: string;
  years: string;
  tankGal: number;
  mpg: number; // combined
  drive: 'RWD' | 'FWD' | 'AWD' | '4WD';
};

const m = (
  make: string, model: string, years: string, tankGal: number, mpg: number, drive: CarModel['drive'],
): CarModel => ({
  id: `${make}-${model}-${years}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  make, model, years, tankGal, mpg, drive,
});

export const CARS: CarModel[] = [
  // Mazda
  m('Mazda', 'RX-7 FC', '1986–1992', 18.5, 17, 'RWD'),
  m('Mazda', 'RX-7 FD', '1993–2002', 20.1, 16, 'RWD'),
  m('Mazda', 'RX-8', '2004–2012', 15.9, 18, 'RWD'),
  m('Mazda', 'MX-5 Miata NA', '1990–1997', 12.7, 26, 'RWD'),
  m('Mazda', 'MX-5 Miata NB', '1999–2005', 12.7, 25, 'RWD'),
  m('Mazda', 'MX-5 Miata NC', '2006–2015', 12.7, 24, 'RWD'),
  m('Mazda', 'MX-5 Miata ND', '2016–', 11.9, 30, 'RWD'),
  m('Mazda', 'Mazda3', '2019–', 13.2, 30, 'FWD'),
  // Nissan / Infiniti
  m('Nissan', '240SX S13', '1989–1994', 15.9, 21, 'RWD'),
  m('Nissan', '240SX S14', '1995–1998', 17.2, 21, 'RWD'),
  m('Nissan', '350Z', '2003–2009', 20.0, 20, 'RWD'),
  m('Nissan', '370Z', '2009–2020', 19.0, 21, 'RWD'),
  m('Nissan', 'Z', '2023–', 17.4, 20, 'RWD'),
  m('Nissan', 'Altima', '2019–', 16.2, 32, 'FWD'),
  m('Infiniti', 'G35 Coupe', '2003–2007', 20.0, 19, 'RWD'),
  m('Infiniti', 'G37 Coupe', '2008–2013', 20.0, 20, 'RWD'),
  // Toyota / Lexus / Subaru
  m('Toyota', 'GR86 / 86', '2017–', 13.2, 25, 'RWD'),
  m('Subaru', 'BRZ', '2013–', 13.2, 25, 'RWD'),
  m('Toyota', 'Supra MK4', '1993–1998', 18.5, 19, 'RWD'),
  m('Toyota', 'GR Supra 3.0', '2020–', 13.7, 26, 'RWD'),
  m('Toyota', 'GR Corolla', '2023–', 13.2, 24, 'AWD'),
  m('Toyota', 'Corolla', '2019–', 13.2, 33, 'FWD'),
  m('Toyota', 'Camry', '2018–', 15.8, 32, 'FWD'),
  m('Toyota', 'Tacoma', '2016–2023', 21.1, 20, '4WD'),
  m('Toyota', '4Runner', '2010–2024', 23.0, 17, '4WD'),
  m('Toyota', 'RAV4', '2019–', 14.5, 30, 'AWD'),
  m('Lexus', 'IS300', '2001–2005', 17.5, 20, 'RWD'),
  m('Subaru', 'WRX', '2015–', 16.6, 22, 'AWD'),
  m('Subaru', 'WRX STI', '2015–2021', 15.9, 19, 'AWD'),
  // Honda / Acura
  m('Honda', 'S2000', '2000–2009', 13.2, 22, 'RWD'),
  m('Honda', 'Civic Si', '2017–', 12.4, 31, 'FWD'),
  m('Honda', 'Civic Type R', '2017–', 12.4, 25, 'FWD'),
  m('Honda', 'Civic', '2016–', 12.4, 34, 'FWD'),
  m('Honda', 'Accord', '2018–', 14.8, 32, 'FWD'),
  m('Honda', 'CR-V', '2017–', 14.0, 30, 'AWD'),
  m('Acura', 'Integra', '2023–', 12.4, 32, 'FWD'),
  m('Acura', 'RSX Type-S', '2002–2006', 13.2, 26, 'FWD'),
  // Mitsubishi / Hyundai
  m('Mitsubishi', 'Lancer Evo X', '2008–2015', 14.5, 19, 'AWD'),
  m('Hyundai', 'Elantra N', '2022–', 12.4, 25, 'FWD'),
  m('Hyundai', 'Veloster N', '2019–2022', 13.2, 25, 'FWD'),
  m('Hyundai', 'Elantra', '2021–', 12.4, 37, 'FWD'),
  // Ford
  m('Ford', 'Mustang GT', '2015–', 16.0, 19, 'RWD'),
  m('Ford', 'Mustang EcoBoost', '2015–', 15.5, 25, 'RWD'),
  m('Ford', 'Focus ST', '2013–2018', 12.4, 26, 'FWD'),
  m('Ford', 'Fiesta ST', '2014–2019', 12.4, 29, 'FWD'),
  m('Ford', 'F-150', '2015–', 26.0, 20, '4WD'),
  // GM / Dodge / Jeep
  m('Chevrolet', 'Camaro SS', '2016–2024', 19.0, 20, 'RWD'),
  m('Chevrolet', 'Corvette C6', '2005–2013', 18.0, 19, 'RWD'),
  m('Chevrolet', 'Corvette C7', '2014–2019', 18.5, 19, 'RWD'),
  m('Chevrolet', 'Corvette C8', '2020–', 18.5, 19, 'RWD'),
  m('Chevrolet', 'Silverado 1500', '2019–', 24.0, 19, '4WD'),
  m('Dodge', 'Challenger R/T', '2015–2023', 18.5, 19, 'RWD'),
  m('Dodge', 'Charger R/T', '2015–2023', 18.5, 19, 'RWD'),
  m('Jeep', 'Wrangler', '2018–', 17.5, 20, '4WD'),
  // Europe
  m('Volkswagen', 'GTI Mk7', '2015–2021', 13.2, 28, 'FWD'),
  m('Volkswagen', 'Golf R', '2015–', 14.5, 25, 'AWD'),
  m('BMW', '3 Series E36', '1992–1999', 17.2, 21, 'RWD'),
  m('BMW', '3 Series E46', '1999–2006', 16.6, 21, 'RWD'),
  m('BMW', 'M3 E46', '2001–2006', 16.6, 18, 'RWD'),
  m('BMW', 'M3 E92', '2008–2013', 16.6, 16, 'RWD'),
  m('BMW', '3 Series G20', '2019–', 15.6, 30, 'RWD'),
  m('Mini', 'Cooper S', '2014–', 11.6, 30, 'FWD'),
  m('Porsche', '911 (992) Carrera', '2020–', 16.9, 20, 'RWD'),
  m('Porsche', 'Cayman 718', '2017–', 14.3, 22, 'RWD'),
];

export const MAKES = Array.from(new Set(CARS.map((c) => c.make))).sort();
