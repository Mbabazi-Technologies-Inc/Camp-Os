// A sample camp FAQ page for demo mode, where the knowledge-base import uses
// this page instead of going to the internet. It belongs to the made-up demo
// camp, agrees with that camp's saved answers, and mixes the layouts real camp FAQ pages use: question headings, an
// accordion (<details>/<summary>), a definition list and bold lead-ins.
// The questions follow the kinds parents ask (ACA's five categories).

export const DEMO_FAQ_URL = "https://samplepines.example/faq";

export const DEMO_FAQ_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Frequently Asked Questions | Sample Pines Camp</title>
  <script>window.analytics = { page: "faq" };</script>
  <style>.faq h3 { font-weight: 600; }</style>
</head>
<body>
  <header><nav><a href="/">Home</a> <a href="/register">Register</a> <a href="/faq">FAQ</a></nav></header>
  <main>
    <h1>Frequently Asked Questions</h1>
    <p>Can't find your answer here? Contact the camp office.</p>

    <h2>Arrival and departure</h2>
    <div class="faq">
      <h3>What time is sign-in and sign-out?</h3>
      <p>Sign-in on the first day is from 2:00 to 4:00 PM at the main lodge. Sign-out on the last day is from 10:00 to 11:30 AM at the same place.</p>
      <h3>Can someone else pick up my camper?</h3>
      <p>Yes. Campers are only released to adults listed on the registration form. Bring photo ID; we will check it at sign-out.</p>
      <p>To add someone, email the office before the last day of camp.</p>
      <h3>Is there a bus to camp?</h3>
      <p>Not this year. Families drive campers to camp; we're happy to help connect families who want to carpool.</p>
    </div>

    <h2>Packing and belongings</h2>
    <details>
      <summary>What should my camper bring?</summary>
      <p>A sleeping bag and pillow, a flashlight, a refillable water bottle, sunscreen, a hat, rain gear, closed-toe shoes, a swimsuit and towel, and clothes that can get dirty. Please label everything with your camper's name.</p>
    </details>
    <details>
      <summary>Can campers bring phones or smartwatches?</summary>
      <p>No. Phones, smartwatches and other devices stay at home. Campers can write letters home, and the office posts photos online each evening.</p>
    </details>
    <p><strong>Can my camper bring snacks?</strong> Please don't send food. Camp is nut-aware and the kitchen serves three meals and an evening snack every day.</p>

    <h2>Cabins and life at camp</h2>
    <dl>
      <dt>Can my child bunk with a friend?</dt>
      <dd>You can make one cabin-mate request on the registration form. Both campers need to request each other and be within one year of age. We do our best but can't guarantee requests.</dd>
      <dt>What happens if my camper gets homesick?</dt>
      <dd>Homesickness is normal and usually passes in a day or two. Counsellors are trained to help, and the director will call you if it doesn't settle.</dd>
      <dt>Can we send mail?</dt>
      <dd>Yes. Letters and cards are handed out after lunch. Please don't send packages.</dd>
    </dl>

    <h2>Health and safety</h2>
    <h3>Is there a nurse at camp?</h3>
    <p>A registered nurse or first-aider lives on site all week. All medication is handed in at sign-in in its original container and given out by the health staff.</p>
    <h3>Can the kitchen handle special diets?</h3>
    <p>Our cook prepares gluten-free, dairy-free and vegetarian meals. Note dietary needs on the registration form so the kitchen can plan before camp starts.</p>

    <h2>Fees and registration</h2>
    <h3>Is there a sibling discount?</h3>
    <p>Yes. Brothers and sisters each get 10% off after the first camper in a family.</p>
    <h3>What is your refund policy?</h3>
    <p>Cancel more than two weeks before your session for a full refund less the $50 deposit. Within two weeks, half the fee is refunded.</p>
    <h3>Do you offer financial help?</h3>
    <p>Yes. Ask the office about our camper sponsorship fund. No family is turned away for lack of money.</p>
  </main>
  <footer><p>Sample Pines Camp. Questions? Call the office.</p></footer>
</body>
</html>`;

// What a camp website's bot protection shows a server instead of the page
// (as Research found on 4 of 18 lead sites, December 2026). Demo mode serves
// it for any address with "blocked" in it, so the paste fallback can be tried.
export const DEMO_VERIFICATION_HTML = `<!doctype html>
<html lang="en">
<head><title>One moment, please...</title></head>
<body>
  <h1>One moment, please...</h1>
  <p>Please wait while your request is being verified...</p>
  <script src="/.well-known/sgcaptcha/challenge.js"></script>
</body>
</html>`;
