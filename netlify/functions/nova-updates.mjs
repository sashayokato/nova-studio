import manifest from "../../.netlify/nova-release.mjs";
import { announce } from "../lib/bot-updates.mjs";

// Netlify verifies the event signature. There is no public posting endpoint.
export default {
  async deploySucceeded(event) {
    try {
      const result = await announce(event, {manifest});
      console.log("NOVA_WALL", result.status, result.code ?? "", result.postId ?? "", result.warning ?? "");
    } catch {
      console.error("NOVA_WALL internal error; check storage and the wall before retrying");
    }
  }
};
