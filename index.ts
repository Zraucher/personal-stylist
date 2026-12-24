// Makes one paid Seedance 2.5 video with the Higgsfield API and prints its URL.
// Run: node --env-file=.env.local index.ts
import { config, higgsfield } from "@higgsfield/client/v2";

async function main() {
  const credentials = process.env.HF_CREDENTIALS;
  if (!credentials) throw new Error("HF_CREDENTIALS is missing. Add it to .env.local as key-id:key-secret.");

  config({
    credentials,
    maxRetries: 0, // the SDK also retries the submit, which could start (and bill) a second video
    maxPollTime: 15 * 60 * 1000, // the SDK gives up after 5 minutes by default
  });

  const result = await higgsfield.subscribe("bytedance/seedance-2.5/text-to-video", {
    input: {
      prompt: "A cinematic scene at sunset",
      duration: 5,
      resolution: "720p",
      aspect_ratio: "16:9",
    },
    withPolling: true,
  });

  // Anything but "completed" (failed, nsfw, canceled) is not a success.
  if (result.status !== "completed" || !result.video?.url) {
    throw new Error(`No video. Request ${result.request_id} ended as "${result.status}".`);
  }
  console.log(result.video.url);
}

main().catch((error: unknown) => {
  // Name and message only: the full error object can hold the request headers, and so the key.
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : "Unknown error");
  process.exitCode = 1;
});
