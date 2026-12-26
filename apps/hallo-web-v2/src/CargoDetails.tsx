import { useState } from "react";
import {
  CUSTOMER_CARGO_CATEGORIES,
  CUSTOMER_PACKAGING_TYPES,
  customerCargoCopy,
  validateCustomerCargoDetails,
  type CustomerCargoCategory,
  type CustomerPackagingType,
} from "../../customer-mobile-app/src/customer-cargo-contract";
import {
  buildCustomerCargoNotes,
  customerCargoItemCopy,
  getCustomerCargoItems,
  validateCustomerCargoItem,
  type CustomerCargoItem,
} from "../../customer-mobile-app/src/customer-cargo-items";
import { cargoToTons, type CargoUnit } from "../../../src/domain/cargo-load";
import type { T } from "./ui";

export const cargoLanguage = (t: T) =>
  t("en", "om", "am") as "en" | "om" | "am";

export function readCargo(fields: FormData, vehicle: string, t: T) {
  const language = cargoLanguage(t);
  const category = fields.get("category") as CustomerCargoCategory;
  const packagingType = fields.get("package") as CustomerPackagingType;
  const item = fields.get("cargoItem") as CustomerCargoItem | "";
  const description = String(fields.get("cargo") ?? "").trim();
  const requirements = String(fields.get("requirements") ?? "").trim();
  const notes = [
    description,
    requirements && `Special requirements: ${requirements}`,
  ]
    .filter(Boolean)
    .join(" · ");
  if (
    !CUSTOMER_CARGO_CATEGORIES.includes(category) ||
    !CUSTOMER_PACKAGING_TYPES.includes(packagingType)
  ) {
    return {
      error: t(
        "Select a cargo type and packaging.",
        "Gosa feʼumsaa fi saamsaa filadhu.",
        "የጭነት እና የማሸጊያ ዓይነት ይምረጡ።",
      ),
    };
  }
  const packagingError = validateCustomerCargoDetails({
    packagingType,
    vehicleType: vehicle,
  });
  if (packagingError)
    return { error: customerCargoCopy[language].errors[packagingError] };
  const itemError = validateCustomerCargoItem({ category, item, notes });
  if (itemError)
    return { error: customerCargoItemCopy[language].errors[itemError] };
  return {
    cargo: {
      cargoCategory: category,
      packagingType,
      cargoNotes: buildCustomerCargoNotes({ category, item, notes }) || null,
    },
  };
}

export function CargoDetails({
  t,
  capacity,
  date,
  book,
  disabled,
}: {
  t: T;
  capacity: number;
  date: string;
  book: boolean;
  disabled: boolean;
}) {
  const language = cargoLanguage(t);
  const copy = customerCargoCopy[language];
  const itemCopy = customerCargoItemCopy[language];
  const [category, setCategory] =
    useState<CustomerCargoCategory>("general_goods");
  const [item, setItem] = useState("");
  const [unit, setUnit] = useState<CargoUnit>("ton");
  return (
    <>
      {book && (
        <>
          <label>
            {t("Service date", "Guyyaa tajaajilaa", "የአገልግሎት ቀን")}
            <input name="date" type="date" value={date} readOnly />
            <span className="cargo-hint">
              {t(
                "Today · Addis Ababa time",
                "Harʼa · saʼaatii Finfinnee",
                "ዛሬ · በአዲስ አበባ ሰዓት",
              )}
            </span>
          </label>
          <label>
            {t("Cargo type", "Gosa feʼumsaa", "የጭነት ዓይነት")}
            <select
              name="category"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value as CustomerCargoCategory);
                setItem("");
              }}
            >
              {[
                "general_goods" as const,
                ...CUSTOMER_CARGO_CATEGORIES.filter(
                  (value) => value !== "general_goods",
                ),
              ].map((value) => (
                <option key={value} value={value}>
                  {copy.categories[value]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {itemCopy.itemLabel}
            <select
              name="cargoItem"
              value={item}
              aria-describedby="cargo-item-help"
              onChange={(event) => setItem(event.target.value)}
            >
              <option value="">{itemCopy.itemPlaceholder}</option>
              {getCustomerCargoItems(category, language).map(
                ({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ),
              )}
            </select>
            <span className="cargo-hint" id="cargo-item-help">
              {itemCopy.itemHelp}
            </span>
          </label>
        </>
      )}
      <div className="cargo-weight">
        <label>
          {t("Total weight", "Ulfaatina waliigalaa", "ጠቅላላ ክብደት")}
          <input
            disabled={disabled}
            name="tons"
            type="number"
            step=".01"
            min=".01"
            max={capacity / cargoToTons(1, unit)}
            required
          />
        </label>
        <label>
          {t("Unit", "Yuunitii", "መለኪያ")}
          <select
            name="cargoUnit"
            value={unit}
            onChange={(event) => setUnit(event.target.value as CargoUnit)}
          >
            <option value="ton">{t("Ton", "Toonii", "ቶን")}</option>
            <option value="quintal">{t("Quintal", "Kuntaala", "ኩንታል")}</option>
          </select>
        </label>
      </div>
      {book && (
        <>
          <label>
            {t("Packaging type", "Gosa saamsaa", "የማሸጊያ ዓይነት")}
            <select name="package" defaultValue="loose_bulk">
              {CUSTOMER_PACKAGING_TYPES.map((value) => (
                <option key={value} value={value}>
                  {copy.packagingTypes[value]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(
              "Load description (Optional)",
              "Ibsa feʼumsaa (Dirqama miti)",
              "የጭነት መግለጫ (አማራጭ)",
            )}
            <textarea
              name="cargo"
              rows={3}
              maxLength={500}
              placeholder={copy.notesPlaceholder}
            />
          </label>
          <label>
            {t(
              "Special requirements (Optional)",
              "Ulaagaalee addaa (Dirqama miti)",
              "ልዩ መስፈርቶች (አማራጭ)",
            )}
            <textarea
              name="requirements"
              rows={3}
              maxLength={500}
              placeholder={t(
                "e.g. fragile, temperature control",
                "Fakkeenyaaf, salphaatti caba, toʼannoo hoʼaa",
                "ለምሳሌ ተሰባሪ፣ የሙቀት ቁጥጥር",
              )}
            />
          </label>
        </>
      )}
    </>
  );
}
