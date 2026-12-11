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
  en: { findRoute: 'Find route', confirming: 'Confirming places…', confirmPlaces: 'Confirm your places', choosePlaces: 'Confirm pickup and destination to calculate the route.', choosePickup: 'Choose the pickup from the search results.', chooseDropoff: 'Choose the destination from the search results.', lookupFailed: 'Could not confirm these places. Try again or choose a search result.', book: 'Book', clear: 'Clear', locality: 'City / town', area: 'Place', distance: 'Distance', driveTime: 'Drive time' },
  om: { findRoute: 'Daandii barbaadi', confirming: 'Bakkawwan mirkaneessaa jira…', confirmPlaces: 'Bakkawwan filatte mirkaneessi', choosePlaces: 'Daandii shallaguuf bakka kaʼumsaa fi geessumsaa mirkaneessi.', choosePickup: 'Buʼaa barbaacha keessaa bakka kaʼumsaa fili.', chooseDropoff: 'Buʼaa barbaacha keessaa bakka geessumsaa fili.', lookupFailed: 'Bakkawwan mirkaneessuun hin dandaʼamne. Irra deebiʼi ykn buʼaa barbaachaa fili.', book: 'Ajadhu', clear: 'Haqi', locality: 'Magaalaa', area: 'Bakka', distance: 'Fageenya', driveTime: 'Yeroo imalaa' },
  am: { findRoute: 'መንገድ ፈልግ', confirming: 'ቦታዎችን በማረጋገጥ ላይ…', confirmPlaces: 'ቦታዎችዎን ያረጋግጡ', choosePlaces: 'መንገዱን ለማስላት መነሻና መድረሻዎን ያረጋግጡ።', choosePickup: 'ከፍለጋ ውጤቱ መነሻ ቦታዎን ይምረጡ።', chooseDropoff: 'ከፍለጋ ውጤቱ መድረሻዎን ይምረጡ።', lookupFailed: 'ቦታዎቹን ማረጋገጥ አልተቻለም። እንደገና ይሞክሩ ወይም የፍለጋ ውጤት ይምረጡ።', book: 'አዝዝ', clear: 'አጽዳ', locality: 'ከተማ', area: 'ቦታ', distance: 'ርቀት', driveTime: 'የመንገድ ጊዜ' },
};
