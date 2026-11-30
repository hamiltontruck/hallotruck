import type { CustomerPlaceOption } from './customer-quote.service';
import { describeCustomerPlace, uniqueCustomerPlaces } from './customer-place-presentation';
/** Provider city identities represented as administrative areas rather than places. */
export function isCanonicalCustomerCityId(id: string | undefined) {
  return id === "region.606" || id === "region.1713" || id === "county.18973";
}
function normalize(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
/** Confirm exact, unambiguous provider results; prefixes need explicit selection. */
export function exactCustomerPlace(query: string, suggestions: CustomerPlaceOption[]) {
  const requested = normalize(query);
  if (!requested) return null;
  const matches = uniqueCustomerPlaces(suggestions).filter(place =>
    ((place.kind === "locality" || isCanonicalCustomerCityId(place.providerId)) && normalize(describeCustomerPlace(place).title) === requested) ||
    (normalize(place.label) === requested && Boolean(place.context?.trim() || place.label.includes(","))));
  return matches.length === 1 ? matches[0] : null;
}
