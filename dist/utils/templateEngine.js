"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderTemplate = renderTemplate;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
/**
 * Custom EJS-compatible template compiler that avoids external npm package downloads.
 * Support standard EJS tags (<%= %> for values, <%- %> for unescaped HTML, and <% %> for script logic).
 */
function renderTemplate(templateName, data) {
    const templatesDir = path_1.default.join(__dirname, '../templates');
    const layoutPath = path_1.default.join(templatesDir, 'layout.ejs');
    // Format template name to slug format (e.g. WELCOME_PARTNER -> welcome-partner)
    const filename = templateName.toLowerCase().replace(/_/g, '-');
    const templatePath = path_1.default.join(templatesDir, `${filename}.ejs`);
    if (!fs_1.default.existsSync(layoutPath)) {
        throw new Error(`Base layout template not found at: ${layoutPath}`);
    }
    if (!fs_1.default.existsSync(templatePath)) {
        throw new Error(`Email template file not found at: ${templatePath}`);
    }
    const layout = fs_1.default.readFileSync(layoutPath, 'utf8');
    const body = fs_1.default.readFileSync(templatePath, 'utf8');
    // Compile EJS template string into a functional javascript evaluator
    const compile = (html, locals) => {
        const parts = html.split(/(<%[\s\S]*?%>)/g);
        let functionBody = 'let result = ""; with(locals || {}) {\n';
        for (const part of parts) {
            if (!part)
                continue;
            if (part.startsWith('<%=')) {
                const code = part.substring(3, part.length - 2).trim();
                functionBody += `result += (typeof (${code}) !== 'undefined' ? (${code}) : "");\n`;
            }
            else if (part.startsWith('<%-')) {
                const code = part.substring(3, part.length - 2).trim();
                functionBody += `result += (typeof (${code}) !== 'undefined' ? (${code}) : "");\n`;
            }
            else if (part.startsWith('<%')) {
                const code = part.substring(2, part.length - 2).trim();
                functionBody += `${code}\n`;
            }
            else {
                const escaped = part
                    .replace(/\\/g, '\\\\')
                    .replace(/`/g, '\\`')
                    .replace(/\$/g, '\\$');
                functionBody += `result += \`${escaped}\`;\n`;
            }
        }
        functionBody += '} return result;';
        try {
            const fn = new Function('locals', functionBody);
            return fn(locals);
        }
        catch (err) {
            console.error('EJS compilation failed. Function body generated:\n', functionBody);
            throw err;
        }
    };
    const serverBaseUrl = (process.env.API_PUBLIC_URL ||
        process.env.PUBLIC_API_URL ||
        process.env.APP_URL ||
        process.env.SERVER_BASE_URL ||
        'https://api.goeatone.com').replace(/\/$/, '');
    const emailAssetsUrl = `${serverBaseUrl}/email-assets`;
    // Master component metadata defaults for templates
    const templateHeroMeta = {
        'welcome-user': {
            title: 'Welcome',
            hideHeaderTitle: true,
        },
        'birthday-wishes': {
            title: 'Happy Birthday!',
            hideHeaderTitle: true,
        },
        'welcome-partner': {
            title: 'Welcome, partner',
            hideHeaderTitle: true,
        },
        'vendor-order-received': {
            title: 'New Order Received',
            subtitle: data.orderId ? `ORDER NO: #${String(data.orderId).slice(-8).toUpperCase()}` : 'NEW ORDER',
            hideHeaderTitle: true,
        },
        'partner-application-received': {
            title: 'Application Received',
            hideHeaderTitle: true,
        },
        'rider-application-received': {
            title: 'Courier Application Received',
            hideHeaderTitle: true,
        },
        'rider-application-approved': {
            title: 'Courier Application Approved',
            hideHeaderTitle: true,
        },
        'rider-action-required': {
            title: 'Action Required',
            hideHeaderTitle: true,
        },
        'subscription-confirmation': {
            title: 'Subscription Confirmed',
            hideHeaderTitle: true,
        },
        'credentials-alert': {
            title: 'Account Credentials',
            hideHeaderTitle: true,
        },
        'order-confirmed': {
            title: 'Order Confirmed',
            subtitle: data.orderId ? `ORDER NO: #${String(data.orderId).slice(-8).toUpperCase()}` : 'ORDER CONFIRMED',
        },
        'order-on-the-way': {
            title: 'Rider En Route',
            subtitle: data.orderId ? `ORDER NO: #${String(data.orderId).slice(-8).toUpperCase()}` : 'COURIER DISPATCHED',
        },
        'otp-verification': {
            title: 'Verify Your Account',
            subtitle: 'ONE-TIME SECURITY PASSCODE',
        },
        'withdrawal-receipt': {
            title: 'Payout Processed',
            subtitle: data.reference ? `REF NO: #${data.reference}` : 'TRANSACTION SETTLED',
        },
        'password-reset': {
            title: 'Reset Your Password',
            subtitle: 'ACCOUNT SECURITY',
        },
        'new-device-login': {
            title: 'New Device Login',
            subtitle: 'SECURITY ALERT',
        },
        'bank-update-alert': {
            title: 'Bank Details Updated',
            subtitle: 'WALLET SECURITY NOTICE',
        },
        'pin-reset-alert': {
            title: 'Security PIN Reset',
            subtitle: 'WALLET SECURITY NOTICE',
        },
        'order-preparing': {
            title: 'Kitchen Is Cooking',
            subtitle: data.orderId ? `ORDER NO: #${String(data.orderId).slice(-8).toUpperCase()}` : 'IN PREPARATION',
        },
        'order-picked-up': {
            title: 'Order Picked Up',
            subtitle: data.orderId ? `ORDER NO: #${String(data.orderId).slice(-8).toUpperCase()}` : 'EN ROUTE TO YOU',
        },
        'order-accepted': {
            title: 'Order Accepted',
            subtitle: data.orderId ? `ORDER NO: #${String(data.orderId).slice(-8).toUpperCase()}` : 'ACCEPTED BY RESTAURANT',
        },
        'admin-partner-submission-alert': {
            title: 'New Partner Application',
            subtitle: 'ADMIN ALERT',
        },
        'admin-rider-submission-alert': {
            title: 'New Courier Application',
            subtitle: 'ADMIN ALERT',
        },
        'inactivity-reengagement': {
            title: 'We Miss You',
            subtitle: 'SPECIAL OFFER',
        },
    };
    const defaultMeta = templateHeroMeta[filename] || {
        title: data.subject || data.title || '',
        subtitle: '',
        hideHeaderTitle: true,
    };
    const commonLocals = {
        year: new Date().getFullYear(),
        serverBaseUrl,
        emailAssetsUrl,
        heroTitle: data.heroTitle || defaultMeta.title,
        heroSubtitle: data.heroSubtitle || defaultMeta.subtitle,
        hideHeaderTitle: data.hideHeaderTitle ?? defaultMeta.hideHeaderTitle,
        ...data,
    };
    // If the template is an entire standalone document (like welcome-partner.ejs which starts with <!DOCTYPE html>)
    if (body.includes('<!DOCTYPE html>')) {
        return compile(body, commonLocals);
    }
    // Compile template body first
    const bodyHtml = compile(body, commonLocals);
    // Combine body into layout and compile full html
    const fullHtml = layout.replace(/<%- \s*body\s*%>/g, bodyHtml);
    return compile(fullHtml, commonLocals);
}
