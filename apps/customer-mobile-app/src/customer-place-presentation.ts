import type { CustomerPlaceOption } from './customer-quote.service';

export function describeCustomerPlace(place: CustomerPlaceOption) {
  const parts = place.label.split(',').map(part => part.trim()).filter(Boolean);
  return {
    title: place.name?.trim() || parts[0] || place.label,
    detail: place.context?.trim() || parts.slice(1).join(', '),
    coordinates: place.coordinates.every(Number.isFinite) ? `${place.coordinates[1].toFixed(4)}, ${place.coordinates[0].toFixed(4)}` : '',
  };
}

export function uniqueCustomerPlaces(places: CustomerPlaceOption[]) {
  const labels = new Set<string>();
  const providers = new Set<string>();
  return places.filter(place => {
    const label = place.label.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!label || !place.coordinates.every(Number.isFinite) || labels.has(label) || (place.providerId && providers.has(place.providerId))) return false;
    labels.add(label);
    if (place.providerId) providers.add(place.providerId);
    return true;
  });
}

export const customerSmartCopy = {
  en: { book: 'Book', clear: 'Clear', locality: 'City / town', area: 'Place', distance: 'Distance', driveTime: 'Drive time' },
  om: { book: 'Ajaji', clear: 'Haqi', locality: 'Magaalaa', area: 'Bakka', distance: 'Fageenya', driveTime: 'Yeroo geejjibaa' },
  am: { book: 'አዝዝ', clear: 'አጽዳ', locality: 'ከተማ', area: 'ቦታ', distance: 'ርቀት', driveTime: 'የመንገድ ጊዜ' },
};
