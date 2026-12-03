import { defineConfig } from "cypress";

export default defineConfig({
	e2e: {
		baseUrl: 'http://localhost:8090/demo/',
		experimentalRunAllSpecs: true,

		setupNodeEvents(on, config) {
			// implement node event listeners here
		},
	},
});
