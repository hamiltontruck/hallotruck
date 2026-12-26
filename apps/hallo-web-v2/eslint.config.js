import ts from "typescript-eslint";
export default [
  { ignores: ["dist/**", "src/components/generated/**"] },
  ...ts.configs.recommended,
];
