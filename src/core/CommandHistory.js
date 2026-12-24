export class CommandHistory {
  constructor(applyCommand, onChange = () => {}, limit = 120) {
    this.applyCommand = applyCommand;
    this.onChange = onChange;
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }

  execute(command) {
    this.applyCommand(command, 'do');
    this.undoStack.push(command);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
    this.onChange(this);
  }

  undo() {
    const command = this.undoStack.pop();
    if (!command) return false;
    this.applyCommand(command, 'undo');
    this.redoStack.push(command);
    this.onChange(this);
    return true;
  }

  redo() {
    const command = this.redoStack.pop();
    if (!command) return false;
    this.applyCommand(command, 'do');
    this.undoStack.push(command);
    this.onChange(this);
    return true;
  }

  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.onChange(this);
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}
