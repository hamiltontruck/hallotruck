# Four tabs and smart place presentation

Customer navigation is Home, Book, Orders and Profile in that order, with a labelled Book icon. Payments remains reachable from Home. Navigation stays visible during booking and hides while a route field is being edited. The booking layer reserves navigation space so Continue and the last truck card are not covered.

Switching tabs preserves an unfinished booking in an inert, hidden mounted layer. A completed booking starts a fresh draft on the next Book action. Only the active page is visible/accessible; existing server submission and duplicate-write protection remain authoritative.

Suggestions use provider-derived names, context and known locality type, with duplicate labels/provider identities removed. Selecting a suggestion keeps the full routing label and longitude/latitude unchanged, while the closed input presents its short title and readable location detail. Coordinate display is latitude then longitude; storage/routing remain longitude then latitude. Clear invalidates the selection through the existing controlled change handler. Distance and drive time are rendered from the existing real route preview, never fabricated or taken from the reference screenshot.

Validation covers three languages, small viewports, visible keyboard suggestions, pointer selection/clearing, duplicate results, unchanged coordinates, map/CTA/navigation geometry, actual App navigation state, retained unfinished drafts, reset completed drafts and payment access. Map/provider/page fixtures isolate external I/O; they do not prove external geocoding, customer authentication or real GPS.
