import { defineConfig } from "vitest/config";

const project = {
  resolve: {
    alias: {
      "@": process.cwd(),
    },
  },
};

export default defineConfig({
  ...project,
  test: {
    projects: [
      {
        ...project,
        test: {
          name: "node",
          environment: "node",
          include: ["lib/**/*.test.ts"],
        },
      },
      {
        ...project,
        test: {
          name: "dom",
          environment: "jsdom",
          include: ["lib/**/*.test.tsx"],
        },
      },
    ],
  },
});