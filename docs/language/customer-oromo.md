# Customer app: Afaan Oromoo wording

Use short, direct instructions addressed consistently to the customer as `kee`. Translate the action in its transport context. Google Lens screenshots are reference examples; literal translations such as Book → Kitaaba do not describe placing a transport order.

| Meaning | Customer-facing wording |
| --- | --- |
| Book / place a transport order | Geejjiba ajadhu; short navigation: Ajadhu |
| Book a truck | Konkolaataa feʼumsaa ajadhu |
| Pickup location | Bakka feʼumsi irraa kaʼu |
| Drop-off location | Bakka feʼumsi itti geeffamu |
| Cargo details | Odeeffannoo feʼumsaa |
| Optional | Dirqama miti |
| Packaging / load type | Akkaataa itti feʼamu |
| Loose / bulk | Qaphxii malee / jumlaan |
| Specific cargo item | Maqaa meeshaa |
| Track order | Ajaja hordofi |
| Review booking | Ajaja kee irra deebiʼii ilaali |
| Confirm booking | Ajaja mirkaneessi |

Keep review and confirmation distinct. Explain capacity as the weight a truck can carry, rather than mixing English `capacity` into Oromo. Explain privacy and payment history in customer terms rather than database/session/RLS terminology.

This revision updates Oromo labels in Home, route selection, booking, cargo catalog, review/confirmation and related account/help copy. Dictionary keys, English/Amharic values, cargo item/category IDs, pricing and submitted order values are preserved. Existing multilingual Home and booking browser checks cover 320/390/430px (Home also 768px); customer unit tests and build validate integration.
