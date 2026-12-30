import { createForgeEngine } from "@manabrew/forge-wasm";

const out = document.querySelector("#out"), button = document.querySelector("#run");
const say = (text) => (out.textContent += text + "\n");
const card = (name, count = 1) => ({ identity: { name }, count });
const deck = {
  format: "commander",
  commanders: [card("Isamaru, Hound of Konda")],
  cards: [card("Plains", 60), card("Savannah Lions", 12), card("Soul Warden", 12),
    card("Swords to Plowshares", 8), card("Elspeth, Sun's Champion", 7)],
};

/* a very simple stand-in for the player: play what it can, never attack or block */
function answer(input, turn, tried) {
  switch (input.type) {
    case "diceRolled": return { type: "diceRolledAcknowledged" };
    case "revealCards": return { type: "revealCardsAcknowledged" };
    case "mulligan": return { type: "mulliganDecision", keep: true };
    case "chooseAction": {
      const a = input.actions.find((x) => x.type === "cast" && !tried.has(turn + x.id));
      if (!a) return { type: "pass", exhaustStack: false };
      tried.add(turn + a.id);
      return { type: "act", actionId: a.id };
    }
    case "payManaCost": {
      if (input.canConfirmFromPool) return { type: "pay", auto: false };
      const a = input.actions.find((x) => x.type === "activateManaAbility");
      return a ? { type: "act", actionId: a.id } : { type: "cancel" };
    }
    case "chooseAttackers": return { type: "declareAttackers", assignments: [] };
    case "chooseBlockers": return { type: "declareBlockers", assignments: [] };
    case "chooseBoardTargets": return { type: "boardTargets", chosen: input.candidates.slice(-Math.max(1, input.minTargets)) };
    case "chooseBoolean": return { type: "decision", value: false };
    case "chooseCards": return { type: "chooseCardsDecision", chosenCardIds: input.cards.slice(0, input.min).map((c) => c.id) };
    case "chooseFromSelection": return { type: "selectionDecision", chosenIndices: [...Array(input.minTotal).keys()] };
    default: return null;
  }
}

button.onclick = async () => {
  button.disabled = true;
  out.textContent = "";
  if (!crossOriginIsolated) {
    say("FAILED: the two server headers are missing, so Forge cannot start here.");
    return;
  }
  const started = performance.now(), seconds = () => ((performance.now() - started) / 1000).toFixed(1) + " s";
  let engine, view, turn = 0, prompts = 0, finished = false;
  const tried = new Set();
  const finish = (line) => {
    if (finished) return;
    finished = true;
    say(line);
    for (const p of view?.players ?? []) say(`  ${p.name}: ${p.life} life`);
    engine?.dispose();
    button.disabled = false;
  };
  try {
    say("Loading the engine...");
    engine = await createForgeEngine({
      onState(s) {
        view = s.gameView;
        if (view.turn !== turn) say(`Turn ${(turn = view.turn)} (${seconds()})`);
      },
      onPrompt(prompt) {
        if (finished) return;
        if (++prompts > 500 || view.turn > 12 || view.gameOver) return finish(`PASSED: Forge played ${view.turn} turns in ${seconds()}.`);
        const output = answer(prompt.input, view.turn, tried);
        if (!output) return finish(`STOPPED: the test script does not know how to answer "${prompt.input.type}".`);
        setTimeout(() => engine.respond(prompt.promptId, { type: prompt.input.type, output }));
      },
      onError(error) { finish("FAILED: " + (error.message ?? JSON.stringify(error))); },
    });
    say(`Engine loaded (${seconds()}). Starting a Commander game...`);
    await engine.startGame({ deck, opponentDecks: [deck] });
  } catch (error) {
    finish("FAILED: " + error.message);
  }
};
