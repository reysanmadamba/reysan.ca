// Built-in sample posts. The dashboard uses these when the post writer
// (POST /api/me?action=planetcom-generate) has no API key yet, so the
// Generate button still fills the queue with something to review.

const tags = {
  creative: '#webdesign #smallbusiness #websitedesign',
  it: '#ITsupport #cybersecurity #smallbusiness',
  both: '#smallbusiness #webdesign #ITsupport'
};

const cta = {
  creative: "Let's talk: Planetcomcreative.ca or 780-467-5253",
  it: 'Talk to our team: Planetcom.ca or 780-467-5253',
  both: 'One call for both: Planetcom.ca or 780-467-5253'
};

const CTAS = {
  creative: ['We fix that.', 'We can change that.', "Let's fix that.", 'Time for lift-off.', "Let's talk."],
  it: ['We fix that.', "Let's fix that.", 'Book an IT Assessment.', 'Get it secured.', 'Call us today.'],
  both: ['We fix that.', 'We can change that.', "Let's talk.", 'One call does it.']
};
let n = 0;
const post = (department, label, headline, subline, body) => ({
  department, label, headline, subline, cta: CTAS[department][n++ % CTAS[department].length],
  rationale: 'Built-in sample, written ahead of time (the AI writer was not used).',
  caption: `${body}\n\n${cta[department]}\n\n${tags[department]}`
});

export const SAMPLE_POSTS = [
  post('creative', 'Website check', "Your contact form goes nowhere.", "Someone filled it out last week. Nobody got the email.",
    "A broken contact form is silent. No error, no bounce, just enquiries that never arrive.\n\nWe test every form we build and make sure each message lands where you'll see it."),
  post('creative', 'Website check', 'It still says © 2019.', "Small detail. Big signal that nobody's home.",
    "Customers notice the little things: an old year in the footer, a dead news page, last season's photos.\n\nWe keep your site looking looked-after, so visitors know you're open for business."),
  post('creative', 'Website check', "There's no clear next step.", "They liked what they saw. Then they didn't know what to click.",
    "Interest fades fast when the next step isn't obvious.\n\nWe design pages that guide visitors straight to calling, booking or buying."),
  post('creative', 'Website check', 'Your best reviews are hiding.', "Customers love you on Google. Your website doesn't show it.",
    "Your reputation is your best salesperson, but only if people see it.\n\nWe put your real reviews and results where new customers will actually read them."),
  post('creative', 'Website check', 'Your photos are from a stock library.', 'Customers want to see you, not a handshake from 2011.',
    "Generic photos make every business look the same.\n\nWe build sites around your real team, work and space, so people feel like they already know you."),
  post('creative', 'Website check', 'Nobody knows what you charge.', 'No prices, no ranges, no idea. So they ask someone who tells them.',
    "You don't have to list every price, but leaving people guessing sends them elsewhere.\n\nWe help you show enough to start the conversation."),
  post('creative', 'Website check', 'Your menu is a PDF.', 'Nobody wants to pinch and zoom to order dinner.',
    "A PDF menu is hard to read on a phone and invisible to search.\n\nWe turn menus and price lists into fast, readable pages that work on any screen."),
  post('creative', 'Website check', "You can't update it yourself.", 'Every small change means an email, a wait and an invoice.',
    "Changing your hours shouldn't need a developer.\n\nWe build sites you can edit yourself, with help there when you want it."),
  post('creative', 'Website check', 'Your hours are wrong.', "They drove over. You were closed. They won't come back.",
    "Out-of-date details cost you more than one visit.\n\nWe keep your hours, address and contact info consistent everywhere customers look."),
  post('creative', 'Website check', "It's all about you.", 'Customers came to solve their problem. Your homepage talks about your history.',
    "Visitors want to know what you can do for them, fast.\n\nWe write and design homepages that lead with your customers' needs."),
  post('creative', 'Website check', 'Booking takes six steps.', 'Every extra step is a chance to give up.',
    "A booking or quote request should feel effortless.\n\nWe cut forms down to what you really need and make them easy on a phone."),
  post('creative', 'Website check', 'Your Instagram looks better than your website.', 'They tap the link in bio and the magic disappears.',
    "Your social feed builds interest. Your website should close the deal.\n\nWe match your site to the brand people already love online."),
  post('creative', 'Website check', "They can't tell where you serve.", "If your city isn't on the page, Google can't match you to people nearby.",
    "Local customers search by location.\n\nWe make sure your site clearly says where you work, so the right people find you."),
  post('creative', 'Website check', 'Your homepage is a wall of text.', 'Nobody reads it. They scan, get lost and leave.',
    "People skim before they read.\n\nWe structure pages with clear headings, short sections and visuals that get your point across in seconds."),
  post('creative', 'Website check', 'The pop-up shows up first.', "Before they see what you do, they're asked to subscribe.",
    "Asking for an email before earning interest pushes people away.\n\nWe help you capture leads at the right moment, not the first second."),
  post('creative', 'Website check', "It doesn't say why you.", 'Plenty of businesses do what you do. What makes you the one?',
    "If your site sounds like everyone else's, customers will pick on price.\n\nWe help you put what makes you different front and centre."),
  post('creative', 'Website check', 'Your links are broken.', 'One dead page is all it takes to make a business look closed.',
    "Broken links and missing pages quietly chip away at trust.\n\nWe check, fix and keep your site in working order."),
  post('creative', 'Website check', "You don't know if it's working.", 'No tracking, no numbers, no idea where leads come from.',
    "You can't improve what you can't see.\n\nWe set up simple reporting so you know what your website is actually doing for you."),
  post('creative', 'Website check', 'It was built in a weekend.', 'And it still looks like it.',
    "A rushed website can cost more than it saved.\n\nWe build sites properly the first time, made to grow with your business."),
  post('creative', 'Website check', 'Your logo is blurry.', 'It is the first thing they see. It should look like you mean it.',
    "A fuzzy or stretched logo makes a business look careless.\n\nWe make sure your brand looks sharp on every screen."),

  post('it', 'IT check', 'Nobody has tested your backups.', "You'll find out if they work on the worst day possible.",
    "Backups that are never tested are just hope.\n\nWe set up backups for your business and check that they actually restore."),
  post('it', 'Security check', 'Everyone shares one password.', 'When someone leaves, the password walks out with them.',
    "Shared logins make it impossible to know who did what, or to lock someone out.\n\nWe give every person their own secure access, managed in one place."),
  post('it', 'Security check', "There's no second sign-in step.", 'One stolen password is all it takes.',
    "Multi-factor sign-in stops most account takeovers before they start.\n\nWe turn it on across your email and systems without slowing your team down."),
  post('it', 'IT check', 'The Wi-Fi drops every afternoon.', 'Your team has learned to live with it. They shouldn\'t have to.',
    "Unreliable internet wastes hours you never see on a timesheet.\n\nWe fix the network properly so it just works."),
  post('it', 'IT check', 'Your computers are past their prime.', 'Slow, unsupported and one update away from trouble.',
    "Old machines cost time every day and miss security updates.\n\nWe plan replacements before they become emergencies."),
  post('it', 'IT check', "There's no one to call.", 'When something breaks, the whole office stops and guesses.',
    "Every business needs someone who picks up when tech fails.\n\nWe're your IT department, without hiring one."),
  post('it', 'Security check', 'That email looked real.', 'So did the one that emptied the account.',
    "Phishing emails are getting harder to spot.\n\nWe filter what we can and train your team to catch the rest."),
  post('it', 'IT check', 'Your accounts are a mess.', 'Old staff still have access. New staff wait days for theirs.',
    "Messy email and Microsoft 365 accounts are a security risk and a time sink.\n\nWe tidy them up and keep them that way."),

  post('both', 'Business check', 'Nobody knows who owns your domain.', "Until it expires and your website and email go dark together.",
    "Your domain holds up your website and your email at the same time.\n\nWe track it, renew it and keep the keys in your hands."),
  post('both', 'Business check', 'Your vendors blame each other.', 'The web person says it\'s IT. IT says it\'s the website.',
    "When something breaks between systems, you're stuck in the middle.\n\nWith one partner for both, there's one call and one fix."),
  post('both', 'Business check', 'Your website was hacked.', 'And now your email is landing in spam too.',
    "A compromised site can drag your whole business reputation down with it.\n\nWe secure your website and your office systems together."),
  post('both', 'Business check', 'Your enquiries go to an old inbox.', 'The website works. The email behind it doesn\'t.',
    "Website forms, email and accounts all have to line up.\n\nWe set them up so every lead reaches the right person."),
  post('both', 'Business check', "You've outgrown your setup.", 'The website and systems you started with are holding you back.',
    "Growth shows up the cracks in websites and IT at the same time.\n\nWe plan both together so you can keep growing."),
  post('both', 'Business check', 'Too many logins, too many bills.', "Hosting here, email there, support somewhere else.",
    "Scattered services cost money and attention.\n\nWe bring your website and IT under one roof.")
];
