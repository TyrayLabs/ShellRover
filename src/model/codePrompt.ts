// Telling what a server asks for while signing in.
import type { PromptInfo } from "shellrover-native";

export const CODE_LENGTH = 6;

/** Whether the server's only question asks for a one-time code (typed into six boxes). */
export function isCodePrompt(prompts: PromptInfo[]): boolean {
  return prompts.length === 1 && /code|验证码|token|otp|passcode/i.test(prompts[0].text);
}

/** The command that prints the server's own key fingerprint, for `algorithm`. */
export function fingerprintCommand(algorithm: string): string {
  return `ssh-keygen -lf /etc/ssh/ssh_host_${algorithm.toLowerCase()}_key.pub`;
}
