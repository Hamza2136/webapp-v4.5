// Dev server wrapper - runs app in isolated dev environment
// This file is safe to use and won't affect production

// Set dev environment variables before importing server
process.env.PORT = process.env.PORT || '8788';
process.env.NODE_ENV = 'development';
process.env.MAINTENANCE_RATE = process.env.MAINTENANCE_RATE || '0.10';

console.log('🚀 Starting in DEV mode (isolated environment)');
console.log(`   Port: ${process.env.PORT}`);
console.log(`   Environment: ${process.env.NODE_ENV}`);
console.log(`   Maintenance Rate: ${process.env.MAINTENANCE_RATE}`);
console.log('');

// Import and run the actual server (ES modules execute on import)
await import('./server.js');

