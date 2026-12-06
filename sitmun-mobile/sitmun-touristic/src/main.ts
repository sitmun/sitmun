import { provideZoneChangeDetection } from "@angular/core";
import { platformBrowser } from "@angular/platform-browser";

import { defineCustomElements as jeepSqlite } from "jeep-sqlite/loader";

import { AppModule } from "./app/app.module";

platformBrowser()
  .bootstrapModule(AppModule, {
    applicationProviders: [provideZoneChangeDetection()],
  })
  .catch((err) => console.log(err));

jeepSqlite(window);
