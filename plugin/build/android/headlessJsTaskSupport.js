"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.withHeadlessJsTaskSupport = void 0;
var config_plugins_1 = require("@expo/config-plugins");
var generateCode_1 = require("@expo/config-plugins/build/utils/generateCode");
var fs = __importStar(require("fs"));
var path = __importStar(require("path"));
// React Native's New Architecture package (CoreReactPackage) does not register
// the HeadlessJsTaskSupport module before 0.86.0. Without it, JS can't tell a
// headless task it is finished, so Firebase's messaging service only stops at
// its 60 s timeout, and Android redelivers call pushes if the app is swiped away
// in that window. This adds the same module the way React Native 0.86 does.
// Upstream fix: react-native commit 2d78a39 (PR #56267).
var LOG_PREFIX = "react-native-voip-sdk:";
var FIXED_IN_MINOR = 86;
var NEW_ARCH_DEFAULT_FROM_MINOR = 76;
var SUBPACKAGE = "voipsdk";
var MODULE_CLASS = "HeadlessJsTaskSupportModule";
var PACKAGE_CLASS = "HeadlessJsTaskSupportPackage";
var readReactNativeVersion = function (projectRoot) {
    var _a;
    try {
        var packageJsonPath = require.resolve("react-native/package.json", { paths: [projectRoot] });
        return (_a = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")).version) !== null && _a !== void 0 ? _a : null;
    }
    catch (_b) {
        return null;
    }
};
var parseMinor = function (version) {
    var _a = version.split(".").map(function (part) { return parseInt(part, 10); }), major = _a[0], minor = _a[1];
    if (major !== 0 || Number.isNaN(minor)) {
        return null;
    }
    return minor;
};
var isNewArchEnabled = function (config, minor) {
    var _a, _b;
    var explicit = (_b = (_a = config.android) === null || _a === void 0 ? void 0 : _a.newArchEnabled) !== null && _b !== void 0 ? _b : config.newArchEnabled;
    return explicit !== null && explicit !== void 0 ? explicit : minor >= NEW_ARCH_DEFAULT_FROM_MINOR;
};
// Returns why the module is not needed, or null when it must be added.
var skipReason = function (config, projectRoot) {
    var version = readReactNativeVersion(projectRoot);
    if (!version) {
        return "React Native version not found";
    }
    var minor = parseMinor(version);
    if (minor === null || minor >= FIXED_IN_MINOR) {
        return "React Native ".concat(version, " has it");
    }
    if (!isNewArchEnabled(config, minor)) {
        return "the old architecture already has it";
    }
    return null;
};
var moduleSource = function (packageName) { return "package ".concat(packageName, "\n\nimport com.facebook.common.logging.FLog\nimport com.facebook.fbreact.specs.NativeHeadlessJsTaskSupportSpec\nimport com.facebook.react.bridge.Promise\nimport com.facebook.react.bridge.ReactApplicationContext\nimport com.facebook.react.jstasks.HeadlessJsTaskContext\nimport com.facebook.react.module.annotations.ReactModule\n\n// Generated by react-native-voip-sdk. React Native before 0.86 doesn't register\n// this module in the New Architecture, so headless tasks never report finished.\n// Same behaviour as React Native's own HeadlessJsTaskSupportModule.\n@ReactModule(name = NativeHeadlessJsTaskSupportSpec.NAME)\nclass ").concat(MODULE_CLASS, "(reactContext: ReactApplicationContext) :\n    NativeHeadlessJsTaskSupportSpec(reactContext) {\n\n  override fun notifyTaskRetry(taskIdDouble: Double, promise: Promise) {\n    val taskId = taskIdDouble.toInt()\n    val headlessJsTaskContext = HeadlessJsTaskContext.getInstance(reactApplicationContext)\n    if (headlessJsTaskContext.isTaskRunning(taskId)) {\n      promise.resolve(headlessJsTaskContext.retryTask(taskId))\n    } else {\n      FLog.w(").concat(MODULE_CLASS, "::class.java, \"Tried to retry non-active task with id %d. Did it time out?\", taskId)\n      promise.resolve(false)\n    }\n  }\n\n  override fun notifyTaskFinished(taskIdDouble: Double) {\n    val taskId = taskIdDouble.toInt()\n    val headlessJsTaskContext = HeadlessJsTaskContext.getInstance(reactApplicationContext)\n    if (headlessJsTaskContext.isTaskRunning(taskId)) {\n      headlessJsTaskContext.finishTask(taskId)\n    } else {\n      FLog.w(").concat(MODULE_CLASS, "::class.java, \"Tried to finish non-active task with id %d. Did it time out?\", taskId)\n    }\n  }\n}\n"); };
var packageSource = function (packageName) { return "package ".concat(packageName, "\n\nimport com.facebook.fbreact.specs.NativeHeadlessJsTaskSupportSpec\nimport com.facebook.react.BaseReactPackage\nimport com.facebook.react.bridge.NativeModule\nimport com.facebook.react.bridge.ReactApplicationContext\nimport com.facebook.react.module.model.ReactModuleInfo\nimport com.facebook.react.module.model.ReactModuleInfoProvider\n\n// Generated by react-native-voip-sdk. See ").concat(MODULE_CLASS, ".\nclass ").concat(PACKAGE_CLASS, " : BaseReactPackage() {\n\n  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =\n      if (name == NativeHeadlessJsTaskSupportSpec.NAME) ").concat(MODULE_CLASS, "(reactContext) else null\n\n  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {\n    mapOf(\n        NativeHeadlessJsTaskSupportSpec.NAME to\n            ReactModuleInfo(\n                NativeHeadlessJsTaskSupportSpec.NAME,\n                ").concat(MODULE_CLASS, "::class.java.name,\n                false, // canOverrideExistingModule\n                false, // needsEagerInit\n                false, // isCxxModule\n                true, // isTurboModule\n            ))\n  }\n}\n"); };
// Writes the two Kotlin files under <app package>.voipsdk.
var withHeadlessJsTaskSupportFiles = function (config) {
    return (0, config_plugins_1.withDangerousMod)(config, [
        "android",
        function (config) { return __awaiter(void 0, void 0, void 0, function () {
            var appPackage, packageName, dir;
            var _a;
            return __generator(this, function (_b) {
                appPackage = (_a = config.android) === null || _a === void 0 ? void 0 : _a.package;
                if (!appPackage) {
                    console.warn("".concat(LOG_PREFIX, " HeadlessJsTaskSupport not added (android.package is not set)"));
                    return [2 /*return*/, config];
                }
                packageName = "".concat(appPackage, ".").concat(SUBPACKAGE);
                dir = path.join.apply(path, __spreadArray([config.modRequest.platformProjectRoot,
                    "app/src/main/java"], packageName.split("."), false));
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(path.join(dir, "".concat(MODULE_CLASS, ".kt")), moduleSource(packageName));
                fs.writeFileSync(path.join(dir, "".concat(PACKAGE_CLASS, ".kt")), packageSource(packageName));
                return [2 /*return*/, config];
            });
        }); },
    ]);
};
// Registers the package in MainApplication.kt's getPackages().
var withHeadlessJsTaskSupportRegistration = function (config) {
    return (0, config_plugins_1.withMainApplication)(config, function (config) {
        var _a;
        var appPackage = (_a = config.android) === null || _a === void 0 ? void 0 : _a.package;
        if (config.modResults.language !== "kt" || !appPackage) {
            console.warn("".concat(LOG_PREFIX, " HeadlessJsTaskSupport not registered (MainApplication is not Kotlin)"));
            return config;
        }
        var packageName = "".concat(appPackage, ".").concat(SUBPACKAGE);
        // mergeContents throws when an anchor is missing: keep the file as it is then.
        try {
            var withImport = (0, generateCode_1.mergeContents)({
                src: config.modResults.contents,
                newSrc: "import ".concat(packageName, ".").concat(PACKAGE_CLASS),
                tag: "react-native-voip-sdk-headless-js-task-support-import",
                anchor: /^import com\.facebook\.react\.PackageList$/,
                offset: 1,
                comment: "//",
            });
            var withAdd = (0, generateCode_1.mergeContents)({
                src: withImport.contents,
                newSrc: "              add(".concat(PACKAGE_CLASS, "())"),
                tag: "react-native-voip-sdk-headless-js-task-support-package",
                anchor: /PackageList\(this\)\.packages\.apply\s*\{/,
                offset: 1,
                comment: "//",
            });
            config.modResults.contents = withAdd.contents;
        }
        catch (error) {
            console.warn("".concat(LOG_PREFIX, " HeadlessJsTaskSupport not registered (MainApplication.kt layout not recognised)"));
        }
        return config;
    });
};
var withHeadlessJsTaskSupport = function (config) {
    var _a, _b;
    var projectRoot = (_b = (_a = config._internal) === null || _a === void 0 ? void 0 : _a.projectRoot) !== null && _b !== void 0 ? _b : process.cwd();
    var reason = skipReason(config, projectRoot);
    if (reason) {
        console.log("".concat(LOG_PREFIX, " HeadlessJsTaskSupport not added (").concat(reason, ")"));
        return config;
    }
    config = withHeadlessJsTaskSupportFiles(config);
    config = withHeadlessJsTaskSupportRegistration(config);
    return config;
};
exports.withHeadlessJsTaskSupport = withHeadlessJsTaskSupport;
