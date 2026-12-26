import {
  LayoutDashboard,
  Truck,
  LocateFixed,
  Calculator,
  Package,
  Wallet,
  Bell,
  Headphones,
  UserRound,
} from "lucide-react";
export type T = (en: string, or: string, am: string) => string;
export const links = (t: T) =>
  [
    ["dashboard", t("Overview", "Cuunfaa", "አጠቃላይ"), LayoutDashboard],
    ["book", t("Book a truck", "Konkolaataa qabadhu", "መኪና ይዘዙ"), Truck],
    ["track", t("Track shipment", "Feʼiisa hordofi", "ጭነት ይከታተሉ"), LocateFixed],
    ["quote", t("Price calculator", "Gatii shallagi", "ዋጋ ያስሉ"), Calculator],
    ["orders", t("My orders", "Ajajawwan koo", "ትዕዛዞቼ"), Package],
    [
      "payments",
      t("Payments & receipts", "Kaffaltii fi nagahee", "ክፍያና ደረሰኝ"),
      Wallet,
    ],
    ["alerts", t("Notifications", "Beeksisoota", "ማሳወቂያዎች"), Bell],
    ["support", t("Customer support", "Deeggarsa", "ድጋፍ"), Headphones],
    [
      "profile",
      t("Profile & settings", "Eenyummaa fi qindaaʼina", "መገለጫና ቅንብሮች"),
      UserRound,
    ],
  ] as const;
