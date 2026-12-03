import 'dotenv/config';
import { validateStartupEnv } from './config/env.js';
import app from './app.js';

validateStartupEnv();

const PORT = Number(process.env.PORT || 5000);

app.listen(PORT, () => {
  console.log(`NEEDNEST API server running on http://localhost:${PORT}`);
});
