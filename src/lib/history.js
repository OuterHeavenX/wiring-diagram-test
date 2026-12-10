// Undo/redo for the diagram. Every snapshot is an immutable doc object.

const LIMIT = 50;

export const initialHistory = (doc) => ({ doc, past: [], future: [] });

/**
 * Actions:
 *   { type: "commit", doc | update } change that gets its own undo step
 *   { type: "set", doc | update } change with no undo step (drag frames, typing)
 *   { type: "checkpoint", before } add an undo step back to `before` (end of a drag/typing)
 *   { type: "undo" } / { type: "redo" }
 *   { type: "load", doc }         new diagram, clear history
 */
export function historyReducer(state, action) {
  switch (action.type) {
    case "commit": {
      // `update` builds the change from the doc as it is now, which is the only
      // safe way to change a doc from a callback that has waited: two deletes
      // waiting for the wire routes land in the same moment, and one built from
      // a doc read before the wait would put back what the other removed - on
      // screen and in the saved file.
      const doc = action.update ? action.update(state.doc) : action.doc;
      if (doc === state.doc) return state;
      return { doc, past: [...state.past.slice(-(LIMIT - 1)), state.doc], future: [] };
    }
    case "set": {
      const doc = action.update ? action.update(state.doc) : action.doc;
      return doc === state.doc ? state : { ...state, doc };
    }
    case "checkpoint":
      if (action.before === state.doc) return state;
      return { ...state, past: [...state.past.slice(-(LIMIT - 1)), action.before], future: [] };
    case "undo": {
      const prev = state.past[state.past.length - 1];
      if (!prev) return state;
      return { doc: prev, past: state.past.slice(0, -1), future: [...state.future, state.doc] };
    }
    case "redo": {
      const next = state.future[state.future.length - 1];
      if (!next) return state;
      return { doc: next, past: [...state.past, state.doc], future: state.future.slice(0, -1) };
    }
    case "load":
      return initialHistory(action.doc);
    default:
      return state;
  }
}
