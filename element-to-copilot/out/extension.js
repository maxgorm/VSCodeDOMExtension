"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const commands_1 = require("./commands");
let controller;
function activate(context) {
    controller = new commands_1.ElementToCopilotController(context);
    context.subscriptions.push(controller);
}
function deactivate() {
    controller?.dispose();
    controller = undefined;
}
//# sourceMappingURL=extension.js.map