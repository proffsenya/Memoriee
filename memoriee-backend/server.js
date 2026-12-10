const app = require('./src/app');
const PORT = process.env.PORT || 5000;

app.locals.databaseReady.then(() => {
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}).catch(() => {
  process.exitCode = 1;
});
