// Terminal handlers for the isolated hold. There is deliberately no
// release flag, dispatch callback, provider token or upstream connection.
export const holdReason = "C07_PRODUCT_EXECUTION_HELD";

export function heldEndpoint(request, response) {
  request.resume();
  response.writeHead(423, {
    "Content-Type": "application/json", "Cache-Control": "no-store", Connection: "close"
  });
  response.end(JSON.stringify({ allowed: false, reason: holdReason }));
}

// Entrypoint for pre-receive and reference-transaction in a disposable bare
// repository. Non-zero at the prepared phase prevents the local ref change.
export function holdGitUpdate(phase) {
  if (phase === "aborted" || phase === "committed") return;
  process.stdin.resume();
  process.stderr.write(holdReason + "\n");
  process.exitCode = 1;
}
