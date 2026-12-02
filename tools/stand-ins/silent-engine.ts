// A stand-in engine for the forwarder's process test (apps/cli/test/hook.test.ts, A12 gate, test
// finding 7): it listens on 127.0.0.1, takes every request and never answers. It prints its port on
// one line and runs until it is killed. It is a process of its own, not part of the test, because in
// the product folders only the engine opens sockets (İ-01, .dependency-cruiser.cjs).
import http from 'node:http';

const server = http.createServer(() => {});
server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  if (address !== null && typeof address === 'object') process.stdout.write(`${address.port}\n`);
});
