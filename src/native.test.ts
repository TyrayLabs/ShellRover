// The native SSH session called the way the app calls it: from TSX, outside
// any component, after an await (as `connectHost` does).
import { expect, test } from "nsh/test";
import { SshSession, type SshEvent } from "shellrover-native";

test("a session started from TSX reports a refused connection", async () => {
  await Promise.resolve();
  const events: SshEvent[] = [];
  const session = new SshSession();
  // Port 1 on this machine: nothing listens, the connection is refused at once.
  void session.start(
    { target: { host: "127.0.0.1", port: 1, user: "nobody", auth: "agent" }, term: "xterm-256color", encoding: "UTF-8", timeoutSeconds: 5 },
    (event) => events.push(event),
  );
  const deadline = Date.now() + 10000;
  while (!events.some((e) => e.kind === "closed") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  const closed = events.find((e) => e.kind === "closed");
  expect(closed?.level).toBe("error");
  expect(events.some((e) => e.kind === "log" && e.text?.startsWith("正在连接"))).toBe(true);
});
