import { bootstrapApplication } from '@angular/platform-browser';
import { startLanguage } from './app/core/i18n';

// The texts come first: modules of the app may already use them while they load.
startLanguage()
  .then(() => Promise.all([import('./app/app'), import('./app/app.config')]))
  .then(([{ App }, { appConfig }]) => bootstrapApplication(App, appConfig))
  .catch((e) => console.error(e));
