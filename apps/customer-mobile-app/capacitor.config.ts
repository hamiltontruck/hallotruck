import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "com.hallotruck.customer",
  appName: "HALLO Shipper",
  webDir: "dist",
  android: { allowMixedContent: false },
  plugins: {
    SystemBars: { insetsHandling: "native", initialViewportFitValueHint: "cover" },
  },
};
export default config;
