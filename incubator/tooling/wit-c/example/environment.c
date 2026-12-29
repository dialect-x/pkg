#include "environment.h"

// Supplies fixed data without inheriting arguments or environment variables from the process.
static env_list_string env_get_arguments(wit_call *call) {
  wit_string *args = wit_alloc(call, 3 * sizeof *args);
  if (!args) return (env_list_string){0};
  args[0] = wit_text("demo");
  args[1] = wit_text("");
  args[2] = wit_text("two words");
  return (env_list_string){args, 3};
}

static env_list_tuple_string_string env_get_environment(wit_call *call) {
  env_tuple_string_string *pairs = wit_alloc(call, 2 * sizeof *pairs);
  if (!pairs) return (env_list_tuple_string_string){0};
  pairs[0] = (env_tuple_string_string){wit_text("EMPTY"), wit_text("")};
  pairs[1] = (env_tuple_string_string){wit_text("LABEL"), wit_text("café=🍋")};
  return (env_list_tuple_string_string){pairs, 2};
}

static wit_option_string env_initial_cwd(wit_call *call) {
  (void)call;
  return (wit_option_string){true, wit_text("/work")};
}
