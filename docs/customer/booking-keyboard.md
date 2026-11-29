# Booking place search with an Android keyboard

The simple booking map retained a 490–540px minimum height while Android reduced the visible app area to about 330px. Absolutely positioned place suggestions appeared below that area. A regression fixture reproduced the first result at y=658px.

While a route field has focus, keep the existing map mounted but reduce its canvas to 72px, remove the fixed minimum height, and put suggestions into the form's scroll flow. Reveal the active field after focus, visible-viewport resize and result updates. Bound route-fit padding to the actual canvas size so compact map resize remains valid.

Search runs only for the focused field, clears prior results during debounce, ignores responses from aborted queries and closes on leaving the field. Pointer selection retains focus until the result's coordinates are committed, then closes the keyboard. No geocoder, routing, pricing, capacity or booking submission contract changes.

Validation uses the real place-search/map component with synthetic providers and a 330px visible app area at 320/390/430px widths in EN/OR/AM. It checks visible/tappable suggestions using mobile touch emulation, coordinate selection, stale response rejection, blur cleanup and compact-map padding. This emulates IME resize; it is not a physical Android keyboard test. Existing booking and full Customer fixture suites also run.
