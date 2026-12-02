// Live character count under the text fields that have a counter.
document.addEventListener("DOMContentLoaded", function () {
  var counters = document.querySelectorAll(".counter[data-for]");
  counters.forEach(function (counter) {
    var field = document.getElementById(counter.getAttribute("data-for"));
    if (!field) {
      return;
    }
    var update = function () {
      counter.textContent = field.value.length + " characters";
    };
    field.addEventListener("input", update);
    update();
  });
});
