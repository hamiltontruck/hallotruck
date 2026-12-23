# Typed places and route Continue

The reported screen had pickup/drop-off text but no confirmed place coordinates. Continue correctly could not advance, but a stronger purple rule overrode its disabled styling, making it look enabled.

When both names have been typed without selecting suggestions, show an actionable Find route control. Confirm only a unique exact city/locality name from the geocoder, or a full contextual provider label. Prefixes, ambiguous cities, and businesses with a matching short name require explicit suggestion selection. Existing canonical Addis Ababa/Djibouti City identities retain locality classification. Provider coordinates and full labels are preserved.

After places are confirmed, the existing parent route request calculates distance/driving time. Only its valid route enables Continue to the truck picker. Loading, empty inputs and routing failures have honest disabled states. Search confirmation is cancelled if text changes or the component unmounts. No guessed coordinates, hardcoded route metrics, quote changes or booking writes are introduced.

Validation covers EN/OR/AM typed Adama/Hirna fixture confirmation, calculated-route gating, ambiguity, lookup/routing failure, cancellation after editing, and disabled appearance. Existing keyboard, navigation, booking, full Customer fixture, unit, build and lint checks also run. Fixture provider results are not live external geocoding or routing QA.
